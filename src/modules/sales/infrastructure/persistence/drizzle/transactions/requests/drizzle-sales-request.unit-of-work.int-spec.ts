import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import { salesRequestSubmittedV1Schema } from '@cadenway/contracts/events/billing-service';
import { runWithOrganizationContext, type OrganizationContext } from '@cadenway/nest-common';
import {
  SystemTransactionRunner,
  TenantTransactionRunner,
  type DatabaseSchema,
} from '@cadenway/nest-common/database';
import type { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import type { SalesRequestKey } from '../../../../../application/models/requests/sales-request-key.model.js';
import { SalesRequestOutbox } from '../../../../messaging/outbox/requests/sales-request-outbox.adapter.js';
import { DrizzleSalesRequestRetention } from '../../repositories/requests/drizzle-sales-request-retention.repository.js';
import { DrizzleSalesRequestUnitOfWork } from './drizzle-sales-request.unit-of-work.js';

const project = `cadenway-billing-sales-test-${String(process.pid)}`;
const owner = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';
const record = {
  plan: 'enterprise',
  teamSize: null,
  message: 'Nous passons à 200 personnes.',
  contactEmail: null,
  requesterEmail: 'camille.martin@ateliernord.fr',
  currentPlan: 'team',
  seatQuantity: 25,
  seatsInUse: 18,
} as const;

function compose(...args: readonly string[]): string {
  return execFileSync(
    'docker',
    ['compose', '--project-name', project, '--file', 'compose.dev.yaml', ...args],
    {
      encoding: 'utf8',
      env: { ...process.env, DEV_POSTGRES_PORT: '0', DEV_NATS_PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

function context(organizationId: string | null): OrganizationContext {
  return {
    organizationId,
    actor: { type: 'system', id: 'billing-service' },
    role: null,
    scopes: [],
  };
}

/** Validates the restricted payload with the generated schema, then stores it as the kit would. */
const validatingWriter: Pick<OutboxWriter, 'append'> = {
  append: async (scope, _schemas, name, payload) => {
    const event = { id: randomUUID(), occurredAt: new Date().toISOString(), ...payload };
    salesRequestSubmittedV1Schema.parse(event);
    await scope.client.query(
      `insert into outbox_events (id, event_name, subject, stream, organization_id, payload)
       values ($1, $2, $3, 'EVENTS_RESTRICTED', $4, $5)`,
      [event.id, name, `restricted.${name}`, scope.organizationId, JSON.stringify(event)],
    );
    return { id: event.id, occurredAt: event.occurredAt };
  },
};

describe('sales requests on PostgreSQL', () => {
  let migrator: pg.Pool | undefined;
  let application: pg.Pool | undefined;
  let tenant: TenantTransactionRunner<DatabaseSchema>;
  let system: SystemTransactionRunner<DatabaseSchema>;
  let work: DrizzleSalesRequestUnitOfWork;
  let started = false;
  const inTenant = <T>(organizationId: string, run: () => Promise<T>): Promise<T> =>
    runWithOrganizationContext(context(organizationId), run);
  const key = (organizationId: string, idempotencyKey: string, body = '{}'): SalesRequestKey => ({
    organizationId,
    actorId: owner,
    idempotencyKey,
    body,
  });

  beforeAll(async () => {
    started = true;
    compose('up', '--detach', '--wait', '--wait-timeout', '120', 'postgres');
    const port = compose('port', 'postgres', '5432').trim().split(':').at(-1);
    if (port === undefined) throw new Error('PostgreSQL port was not published.');
    migrator = new pg.Pool({
      connectionString: `postgres://billing_migrator:billing_migrator@127.0.0.1:${port}/billing`,
    });
    await migrate(drizzle({ client: migrator }), { migrationsFolder: resolve('migrations') });
    application = new pg.Pool({
      connectionString: `postgres://billing_app:billing_app@127.0.0.1:${port}/billing`,
      max: 4,
    });
    tenant = new TenantTransactionRunner<DatabaseSchema>(application);
    system = new SystemTransactionRunner<DatabaseSchema>(application);
    work = new DrizzleSalesRequestUnitOfWork(tenant, new SalesRequestOutbox(validatingWriter));
  });

  afterAll(async () => {
    try {
      await application?.end();
      await migrator?.end();
    } finally {
      if (started) compose('down', '--volumes', '--remove-orphans');
    }
  });

  it('records one request with its restricted event and answers repeats for 7 days', async () => {
    const organizationId = randomUUID();
    const first = key(organizationId, 'sales-1');
    const opened = await inTenant(organizationId, () => work.begin(first));
    if (opened.status !== 'open') throw new Error('Expected an open key.');
    await expect(inTenant(organizationId, () => work.begin(first))).resolves.toEqual({
      status: 'in-progress',
    });
    const receipt = await inTenant(organizationId, () => work.record(first, opened.lease, record));

    await expect(inTenant(organizationId, () => work.begin(first))).resolves.toEqual({
      status: 'replay',
      result: { status: 'accepted', receipt },
    });
    await expect(
      inTenant(organizationId, () => work.begin(key(organizationId, 'sales-1', '{"x":1}'))),
    ).resolves.toEqual({ status: 'key-reused' });
    await expect(
      inTenant(organizationId, () => work.begin(key(organizationId, 'sales-2'))),
    ).resolves.toEqual({ status: 'replay', result: { status: 'accepted', receipt } });

    const events = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const result = await client.query(
          'select subject, payload from outbox_events where organization_id = $1',
          [organizationId],
        );
        return result.rows;
      }),
    );
    expect(events).toHaveLength(1);
    expect(events).toMatchObject([
      {
        subject: 'restricted.sales-request.submitted.v1',
        payload: {
          salesRequestId: receipt.id,
          actor: { type: 'user', id: owner },
          requesterEmail: 'camille.martin@ateliernord.fr',
          seatsInUse: 18,
        },
      },
    ]);
  });

  it('refuses a stale caller whose lease expired and a retry took over', async () => {
    const organizationId = randomUUID();
    const request = key(organizationId, 'sales-stale');
    const stale = await inTenant(organizationId, () => work.begin(request));
    if (stale.status !== 'open') throw new Error('Expected an open key.');
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          `update sales_request_keys set lease_expires_at = clock_timestamp() - interval '1 second'
           where organization_id = $1`,
          [organizationId],
        );
      }),
    );
    await expect(
      inTenant(organizationId, () => work.record(request, stale.lease, record)),
    ).rejects.toThrow();

    const retry = await inTenant(organizationId, () => work.begin(request));
    if (retry.status !== 'open') throw new Error('Expected the retry to hold the key.');
    expect(retry.lease).not.toBe(stale.lease);
    await inTenant(organizationId, () => work.release(request, stale.lease));
    await expect(
      inTenant(organizationId, () =>
        work.refuse(request, stale.lease, { status: 'contact-email-required' }),
      ),
    ).rejects.toThrow();
    await expect(inTenant(organizationId, () => work.begin(request))).resolves.toEqual({
      status: 'in-progress',
    });
    const receipt = await inTenant(organizationId, () => work.record(request, retry.lease, record));
    await expect(inTenant(organizationId, () => work.begin(request))).resolves.toEqual({
      status: 'replay',
      result: { status: 'accepted', receipt },
    });
  });

  it('publishes a sent request even behind a full batch of unsent ones', async () => {
    const submit = async (): Promise<string> => {
      const organizationId = randomUUID();
      const request = key(organizationId, 'sales-batch');
      const opened = await inTenant(organizationId, () => work.begin(request));
      if (opened.status !== 'open') throw new Error('Expected an open key.');
      await inTenant(organizationId, () => work.record(request, opened.lease, record));
      return organizationId;
    };
    await submit();
    await submit();
    const sent = await submit();
    await inTenant(sent, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          `update outbox_events set status = 'sent', sent_at = clock_timestamp()
           where organization_id = $1`,
          [sent],
        );
      }),
    );
    const retention = new DrizzleSalesRequestRetention(system);

    await expect(
      runWithOrganizationContext(context(null), () => retention.markPublished(1)),
    ).resolves.toBe(1);
    const published = await inTenant(sent, () =>
      tenant.run(async ({ client }) => {
        const result = await client.query(
          'select published_at is not null as published from sales_requests where organization_id = $1',
          [sent],
        );
        return result.rows;
      }),
    );
    expect(published).toEqual([{ published: true }]);
  });

  it('erases the message and addresses 30 days after publication, never before', async () => {
    const organizationId = randomUUID();
    const request = key(organizationId, 'sales-erase');
    const opened = await inTenant(organizationId, () => work.begin(request));
    if (opened.status !== 'open') throw new Error('Expected an open key.');
    const receipt = await inTenant(organizationId, () =>
      work.record(request, opened.lease, record),
    );
    const retention = new DrizzleSalesRequestRetention(system);
    const asSystem = <T>(run: () => Promise<T>): Promise<T> =>
      runWithOrganizationContext(context(null), run);

    await asSystem(() => retention.markPublished(100));
    await expect(asSystem(() => retention.erase(30, 100))).resolves.toBe(0);
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          `update outbox_events set status = 'sent', sent_at = clock_timestamp() - interval '31 days'
           where organization_id = $1`,
          [organizationId],
        );
      }),
    );
    await asSystem(() => retention.markPublished(100));
    await asSystem(() => retention.erase(30, 100));

    const row = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const result = await client.query(
          `select message, contact_email, requester_email, erased_at is not null as erased
           from sales_requests where id = $1`,
          [receipt.id],
        );
        return result.rows[0];
      }),
    );
    expect(row).toEqual({
      message: null,
      contact_email: null,
      requester_email: null,
      erased: true,
    });
  });
});

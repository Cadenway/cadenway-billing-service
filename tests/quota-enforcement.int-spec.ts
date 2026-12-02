import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import {
  QUOTA_THRESHOLD_REACHED_V1,
  QUOTA_THRESHOLD_REACHED_V2,
} from '@cadenway/contracts/events/billing-service';
import { GetBillingQuotaStatusInternalResponse } from '@cadenway/contracts/validators/internal/billing-service';
import { InternalTokenSigner, loadConfig, runWithOrganizationContext } from '@cadenway/nest-common';
import type { Ed25519PrivateJwk, Ed25519PublicJwk } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule, createBillingApplication } from '../src/app.module.js';
import { appConfigSchema } from '../src/config/app-config.js';
import type { MonthlyAllowances } from '../src/modules/usage/application/models/monthly/monthly-allowances.model.js';
import { RecordMonthlyUsage } from '../src/modules/usage/application/use-cases/commands/monthly/record-monthly-usage/record-monthly-usage.use-case.js';
import { QuotaThresholdOutbox } from '../src/modules/usage/infrastructure/messaging/outbox/quotas/quota-threshold-outbox.adapter.js';
import { DrizzleMonthlyUsageUnitOfWork } from '../src/modules/usage/infrastructure/persistence/drizzle/transactions/monthly/drizzle-monthly-usage.unit-of-work.js';

const composeFile = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));
const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
const project = `cadenway-billing-quota-test-${String(process.pid)}`;

/** Atelier Nord, on Free (no committed snapshot): 10,000 API calls, unlimited automation runs. */
const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
/** A second organization on Team: 500,000 API calls and 10,000 automation runs. */
const teamOrganizationId = '01938f6e-0000-7000-8000-000000000002';
/** An organization upgraded from Free to Team during the month. */
const upgradedOrganizationId = '01938f6e-0000-7000-8000-000000000003';
/** Camille Martin (CM), a user actor that never reads the quota status. */
const camilleMartinId = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c24';
const apiTokenId = '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71';

interface Keys {
  readonly publicJwk: Ed25519PublicJwk;
  readonly privateJwk: Ed25519PrivateJwk;
}

interface ThresholdEvent {
  readonly event_name: string;
  readonly payload: Readonly<Record<string, unknown>>;
}

function compose(...args: readonly string[]): string {
  return execFileSync(
    'docker',
    ['compose', '--project-name', project, '--file', composeFile, ...args],
    {
      encoding: 'utf8',
      env: { ...process.env, DEV_POSTGRES_PORT: '0', DEV_NATS_PORT: '0' },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

function port(service: string, containerPort: string): string {
  const result = compose('port', service, containerPort).trim().split(':').at(-1);
  if (!result) throw new Error('A dependency port is missing.');
  return result;
}

function keyPair(kid: string): Keys {
  const { x, d } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
  if (!x || !d) throw new Error('Cannot create synthetic test keys.');
  const publicJwk: Ed25519PublicJwk = { kty: 'OKP', crv: 'Ed25519', x, kid };
  return { publicJwk, privateJwk: { ...publicJwk, d } };
}

function publish(subject: string, payload: unknown): void {
  compose('exec', '-T', 'nats-streams', 'nats', 'pub', subject, JSON.stringify(payload));
}

/** Midnight UTC on the first day of the month `offset` months after the current one. */
function monthStart(offset: number): Date {
  const now = new Date();
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + offset, 1));
}

function apiUsage(
  organizationId: string,
  windowStart: Date,
  calls: number,
): Record<string, unknown> {
  const windowEnd = new Date(windowStart.getTime() + 30_000);
  return {
    id: randomUUID(),
    occurredAt: windowEnd.toISOString(),
    organizationId,
    actor: { type: 'system', id: 'api-gateway' },
    version: 1,
    apiTokenId,
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    calls,
  };
}

describe('monthly quota status and threshold v2', () => {
  const gateway = keyPair('gateway-fixture');
  const automation = keyPair('automation-fixture');
  const organization = keyPair('organization-fixture');
  let app: NestExpressApplication | undefined;
  let migrator: pg.Pool | undefined;
  let started = false;

  beforeAll(async () => {
    started = true;
    compose(
      'up',
      '--detach',
      '--wait',
      '--wait-timeout',
      '120',
      'postgres',
      'nats',
      'nats-streams',
    );
    const postgresPort = port('postgres', '5432');
    migrator = new pg.Pool({
      connectionString: `postgres://billing_migrator:billing_migrator@127.0.0.1:${postgresPort}/billing`,
    });
    await migrate(drizzle({ client: migrator }), { migrationsFolder });

    vi.stubEnv('PORT', '3012');
    vi.stubEnv('LOG_PRETTY', 'false');
    vi.stubEnv(
      'DATABASE_URL',
      `postgres://billing_app:billing_app@127.0.0.1:${postgresPort}/billing`,
    );
    vi.stubEnv('NATS_URL', `nats://127.0.0.1:${port('nats', '4222')}`);
    vi.stubEnv('NATS_USER', 'billing');
    vi.stubEnv('NATS_PASSWORD', 'billing');
    vi.stubEnv('INTERNAL_TOKEN_AUDIENCE', 'billing-service');
    vi.stubEnv(
      'INTERNAL_TOKEN_TRUSTED_ISSUERS',
      JSON.stringify({ 'api-gateway': [gateway.publicJwk] }),
    );
    vi.stubEnv(
      'AUTOMATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS',
      JSON.stringify(automation.publicJwk),
    );
    vi.stubEnv(
      'ORGANIZATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS',
      JSON.stringify(organization.publicJwk),
    );
    vi.stubEnv('BILLING_QUOTA_THRESHOLD_V2_ENABLED', 'true');
    await startBilling({ apiCalls: true, automationRuns: true });
  });

  afterAll(async () => {
    try {
      await app?.close();
      await migrator?.end();
    } finally {
      vi.unstubAllEnvs();
      if (started) compose('down', '--volumes', '--remove-orphans');
    }
  });

  async function startBilling(metering: {
    readonly apiCalls: boolean;
    readonly automationRuns: boolean;
  }): Promise<void> {
    await app?.close();
    app = undefined;
    vi.stubEnv('BILLING_API_USAGE_METERING_ENABLED', String(metering.apiCalls));
    vi.stubEnv('BILLING_AUTOMATION_RUN_METERING_ENABLED', String(metering.automationRuns));
    const next = await createBillingApplication(loadConfig(appConfigSchema), AppModule, {
      write: (): void => undefined,
    });
    await next.listen(0, '127.0.0.1');
    app = next;
  }

  function service(): NestExpressApplication {
    if (app === undefined) throw new Error('Billing did not start.');
    return app;
  }

  async function statusAs(
    issuer: string,
    keys: Keys,
    actor: { readonly type: 'system' | 'user'; readonly id: string },
    organizationId: string,
    path = '/internal/v1/billing/quota-status',
  ): Promise<request.Response> {
    const signer = await InternalTokenSigner.create({ issuer, privateJwk: keys.privateJwk });
    const token = await signer.sign('billing-service', { actor, organizationId });
    return request(service().getHttpServer()).get(path).set('Authorization', `Bearer ${token}`);
  }

  function gatewayStatus(organizationId: string): Promise<request.Response> {
    return statusAs('api-gateway', gateway, { type: 'system', id: 'api-gateway' }, organizationId);
  }

  async function processed(eventId: unknown): Promise<number> {
    const system = service().get<SystemTransactionRunner<DatabaseSchema>>(SystemTransactionRunner);
    const result = await system.run(
      (scope) =>
        scope.client.query(
          'select count(*)::int as count from processed_events where event_id = $1',
          [String(eventId)],
        ),
      { readOnly: true },
    );
    return (result.rows[0] as { readonly count: number } | undefined)?.count ?? -1;
  }

  async function asSystem<T extends pg.QueryResultRow>(
    sql: string,
    values: readonly unknown[],
  ): Promise<T[]> {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const client = await migrator.connect();
    try {
      await client.query('begin');
      await client.query("set local app.system_access = 'on'");
      const result = await client.query<T>(sql, [...values]);
      await client.query('commit');
      return result.rows;
    } finally {
      client.release();
    }
  }

  function thresholdEvents(organizationId: string): Promise<ThresholdEvent[]> {
    return asSystem<ThresholdEvent>(
      `select event_name, payload from outbox_events
        where organization_id = $1 and event_name in ($2, $3)
        order by created_at, event_name`,
      [organizationId, QUOTA_THRESHOLD_REACHED_V1, QUOTA_THRESHOLD_REACHED_V2],
    );
  }

  it('answers api-gateway and automation-service as their own system actors', async () => {
    for (const response of [
      await gatewayStatus(atelierNordId),
      await statusAs(
        'automation-service',
        automation,
        { type: 'system', id: 'automation-service' },
        atelierNordId,
      ),
    ]) {
      expect(response.status).toBe(200);
      expect(response.headers['cache-control']).toBe('private, max-age=60');
      expect(GetBillingQuotaStatusInternalResponse.parse(response.body)).toEqual({
        period: { start: monthStart(0).toISOString(), end: monthStart(1).toISOString() },
        apiCalls: { exceeded: false },
        automationRuns: { exceeded: false },
      });
    }
  });

  it('refuses users, actors that are not their issuer, other issuers and query parameters', async () => {
    const refusals = [
      [
        await statusAs(
          'api-gateway',
          gateway,
          { type: 'user', id: camilleMartinId },
          atelierNordId,
        ),
        403,
      ],
      [
        await statusAs(
          'api-gateway',
          gateway,
          { type: 'system', id: 'automation-service' },
          atelierNordId,
        ),
        403,
      ],
      [
        await statusAs(
          'organization-service',
          organization,
          { type: 'system', id: 'organization-service' },
          atelierNordId,
        ),
        403,
      ],
      [await request(service().getHttpServer()).get('/internal/v1/billing/quota-status'), 401],
      [
        await statusAs(
          'api-gateway',
          gateway,
          { type: 'system', id: 'api-gateway' },
          atelierNordId,
          '/internal/v1/billing/quota-status?organizationId=other',
        ),
        400,
      ],
    ] as const;
    for (const [response, status] of refusals) {
      expect(response.status).toBe(status);
      expect(response.headers['cache-control']).toBe('private, no-store');
    }
    expect(refusals[1][0].body).toMatchObject({ code: 'auth.actor-not-allowed' });
  });

  it('publishes the API call crossing of a month once and reports the allowance used up', async () => {
    const approaching = apiUsage(atelierNordId, new Date(), 7_999);
    publish('evt.api-usage.recorded.v1', approaching);
    await expect.poll(() => processed(approaching.id), { timeout: 15_000 }).toBe(1);
    const crossing = apiUsage(atelierNordId, new Date(), 1);
    publish('evt.api-usage.recorded.v1', crossing);
    publish('evt.api-usage.recorded.v1', crossing);

    await expect
      .poll(() => thresholdEvents(atelierNordId), { timeout: 30_000, interval: 500 })
      .toHaveLength(1);
    const [event] = await thresholdEvents(atelierNordId);
    expect(event?.event_name).toBe(QUOTA_THRESHOLD_REACHED_V2);
    expect(event?.payload).toMatchObject({
      organizationId: atelierNordId,
      actor: { type: 'system', id: 'billing-service' },
      version: 1,
      metric: 'api-calls',
      thresholdPercent: 80,
      used: 8_000,
      limit: 10_000,
      periodStart: monthStart(0).toISOString(),
    });

    const usedUp = apiUsage(atelierNordId, new Date(), 2_000);
    publish('evt.api-usage.recorded.v1', usedUp);
    await expect.poll(() => processed(usedUp.id), { timeout: 15_000 }).toBe(1);
    const before = Date.now();
    const response = await gatewayStatus(atelierNordId);
    expect(response.status).toBe(200);
    const status = GetBillingQuotaStatusInternalResponse.parse(response.body);
    expect(status.apiCalls.exceeded).toBe(true);
    expect(status.automationRuns).toEqual({ exceeded: false });
    const untilEnd = Math.ceil((monthStart(1).getTime() - before) / 1_000);
    expect(status.apiCalls.retryAfterSeconds).toBeGreaterThanOrEqual(Math.max(1, untilEnd - 5));
    expect(status.apiCalls.retryAfterSeconds).toBeLessThanOrEqual(Math.max(1, untilEnd));

    // A worker pass later, the month still has its single crossing.
    await new Promise((resolve) => setTimeout(resolve, 6_000));
    expect(await thresholdEvents(atelierNordId)).toHaveLength(1);

    // The next month starts again from zero and crosses again with the next quota version.
    const nextMonth = apiUsage(atelierNordId, monthStart(1), 8_000);
    publish('evt.api-usage.recorded.v1', nextMonth);
    await expect
      .poll(() => thresholdEvents(atelierNordId), { timeout: 30_000, interval: 500 })
      .toHaveLength(2);
    expect((await thresholdEvents(atelierNordId))[1]?.payload).toMatchObject({
      version: 2,
      metric: 'api-calls',
      used: 8_000,
      limit: 10_000,
      periodStart: monthStart(1).toISOString(),
    });
  }, 90_000);

  it('confirms a pending crossing of the previous month against that month after the rollover', async () => {
    await asSystem(
      `insert into stripe_subscription_snapshots (organization_id, plan, seats, storage_bytes)
       values ($1, 'team', 12, 100000000000)`,
      [teamOrganizationId],
    );
    await asSystem(
      `insert into usage_period_counters
         (organization_id, metric, period_start, generation_start, used)
       values ($1, 'automation-runs', $2, $2, 8500)`,
      [teamOrganizationId, monthStart(-1)],
    );
    await asSystem(
      `insert into usage_monthly_thresholds
         (organization_id, metric, period_start, generation_start, quota_limit, event_version)
       values ($1, 'automation-runs', $2, $2, 10000, 1)`,
      [teamOrganizationId, monthStart(-1)],
    );

    await expect
      .poll(() => thresholdEvents(teamOrganizationId), { timeout: 30_000, interval: 500 })
      .toHaveLength(1);
    expect((await thresholdEvents(teamOrganizationId))[0]?.payload).toMatchObject({
      version: 1,
      metric: 'automation-runs',
      used: 8_500,
      limit: 10_000,
      periodStart: monthStart(-1).toISOString(),
    });
    expect(
      await asSystem<{ readonly confirmed: boolean }>(
        `select confirmed_at is not null as confirmed from usage_monthly_thresholds
          where organization_id = $1`,
        [teamOrganizationId],
      ),
    ).toEqual([{ confirmed: true }]);
    // The current month of the same organization is untouched by the previous month's crossing.
    const response = await gatewayStatus(teamOrganizationId);
    expect(GetBillingQuotaStatusInternalResponse.parse(response.body).automationRuns).toEqual({
      exceeded: false,
    });
  }, 60_000);

  it('appends the v1 and v2 events of a seat crossing in one transaction, or neither', async () => {
    const tenant = service().get<TenantTransactionRunner<DatabaseSchema>>(TenantTransactionRunner);
    const outbox = new QuotaThresholdOutbox(service().get(OutboxWriter), true);
    const crossing = { metric: 'seats', used: 8, limit: 10, thresholdPercent: 80 } as const;
    const asBilling = <T>(work: () => Promise<T>): Promise<T> =>
      runWithOrganizationContext(
        {
          organizationId: teamOrganizationId,
          actor: { type: 'system', id: 'billing-service' },
          role: null,
          scopes: [],
        },
        work,
      );
    const seatEvents = async (): Promise<ThresholdEvent[]> =>
      (await thresholdEvents(teamOrganizationId)).filter(
        ({ payload }) => payload.metric === 'seats',
      );

    await asBilling(() =>
      tenant.run((scope) => outbox.append(scope, teamOrganizationId, 4, crossing)),
    );
    const failure = new Error('the projection write failed');
    await expect(
      asBilling(() =>
        tenant.run(async (scope) => {
          await outbox.append(scope, teamOrganizationId, 5, crossing);
          throw failure;
        }),
      ),
    ).rejects.toBe(failure);

    const events = await seatEvents();
    expect(events.map(({ event_name }) => event_name)).toEqual([
      QUOTA_THRESHOLD_REACHED_V1,
      QUOTA_THRESHOLD_REACHED_V2,
    ]);
    const [v1, v2] = events.map(({ payload }) => payload);
    expect(v2).toEqual({ ...v1, id: v2?.id, periodStart: null });
    expect(v2?.id).not.toBe(v1?.id);
    expect(v1).toMatchObject({ version: 4, used: 8, limit: 10, occurredAt: v2?.occurredAt });
  });

  it('publishes both crossings recorded around a plan upgrade, in version order', async () => {
    const tenant = service().get<TenantTransactionRunner<DatabaseSchema>>(TenantTransactionRunner);
    let allowances: MonthlyAllowances = {
      apiCalls: { kind: 'limited', limit: 10_000 },
      automationRuns: { kind: 'unlimited' },
    };
    const record = new RecordMonthlyUsage(new DrizzleMonthlyUsageUnitOfWork(tenant), {
      read: () => Promise.resolve(allowances),
    });
    const countedAt = new Date();

    // Both crossings commit together, so the worker cannot publish the first one before the
    // second is recorded.
    await runWithOrganizationContext(
      {
        organizationId: upgradedOrganizationId,
        actor: { type: 'system', id: 'billing-service' },
        role: null,
        scopes: [],
      },
      () =>
        tenant.run(async () => {
          await record.execute({
            organizationId: upgradedOrganizationId,
            metric: 'api-calls',
            countedAt,
            units: 8_000,
          });
          allowances = { ...allowances, apiCalls: { kind: 'limited', limit: 500_000 } };
          await record.execute({
            organizationId: upgradedOrganizationId,
            metric: 'api-calls',
            countedAt,
            units: 392_000,
          });
        }),
    );

    await expect
      .poll(() => thresholdEvents(upgradedOrganizationId), { timeout: 30_000, interval: 500 })
      .toHaveLength(2);
    expect(
      (await thresholdEvents(upgradedOrganizationId)).map(({ event_name, payload }) => ({
        event_name,
        version: payload.version,
        used: payload.used,
        limit: payload.limit,
        periodStart: payload.periodStart,
      })),
    ).toEqual([
      {
        event_name: QUOTA_THRESHOLD_REACHED_V2,
        version: 1,
        // `used` is the counter at confirmation, as the contract states.
        used: 400_000,
        limit: 10_000,
        periodStart: monthStart(0).toISOString(),
      },
      {
        event_name: QUOTA_THRESHOLD_REACHED_V2,
        version: 2,
        used: 400_000,
        limit: 500_000,
        periodStart: monthStart(0).toISOString(),
      },
    ]);
  }, 60_000);

  it('answers 503 without caching while a metering flag is off', async () => {
    await startBilling({ apiCalls: true, automationRuns: false });

    const response = await gatewayStatus(atelierNordId);

    expect(response.status).toBe(503);
    expect(response.body).toMatchObject({ code: 'billing.unavailable' });
    expect(response.headers['cache-control']).toBe('private, no-store');
  });
});

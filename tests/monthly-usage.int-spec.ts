import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { GetBillingUsageInternalResponse } from '@cadenway/contracts/validators/internal/billing-service';
import { InternalTokenSigner, loadConfig, runWithOrganizationContext } from '@cadenway/nest-common';
import type { Ed25519PrivateJwk, Ed25519PublicJwk } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import pg from 'pg';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { AppModule, createBillingApplication } from '../src/app.module.js';
import { appConfigSchema } from '../src/config/app-config.js';
import { GetMonthlyAllowances } from '../src/modules/plans/public/catalog/get-monthly-allowances.js';
import { GetMonthlyUsage } from '../src/modules/usage/application/use-cases/queries/monthly/get-monthly-usage/get-monthly-usage.use-case.js';
import { DrizzleMonthlyUsageRepository } from '../src/modules/usage/infrastructure/persistence/drizzle/repositories/monthly/drizzle-monthly-usage.repository.js';

const composeFile = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));
const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
const project = `cadenway-billing-monthly-test-${String(process.pid)}`;

/** Atelier Nord, on Free (no committed snapshot). */
const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
/** A second organization on Team. */
const teamOrganizationId = '01938f6e-0000-7000-8000-000000000002';
/** Camille Martin (CM), the owner the gateway signs in as. */
const camilleMartinId = '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c24';
const apiTokenId = '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71';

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

function keyPair(): {
  readonly publicJwk: Ed25519PublicJwk;
  readonly privateJwk: Ed25519PrivateJwk;
} {
  const { x, d } = generateKeyPairSync('ed25519').privateKey.export({ format: 'jwk' });
  if (!x || !d) throw new Error('Cannot create synthetic test keys.');
  const publicJwk: Ed25519PublicJwk = { kty: 'OKP', crv: 'Ed25519', x, kid: 'gateway-fixture' };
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
  id: string = randomUUID(),
): Record<string, unknown> {
  const windowEnd = new Date(Math.min(windowStart.getTime() + 30_000, monthStart(1).getTime()));
  return {
    id,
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

function automationRun(
  organizationId: string,
  occurredAt: Date,
  id: string = randomUUID(),
): Record<string, unknown> {
  const ruleId = randomUUID();
  return {
    id,
    occurredAt: occurredAt.toISOString(),
    organizationId,
    actor: { type: 'automation', id: ruleId },
    version: 1,
    executionId: randomUUID(),
    ruleId,
    triggerEventId: randomUUID(),
    taskKey: 'CAD-482',
    actionType: 'priority',
  };
}

describe('monthly API call and automation run counters', () => {
  const gateway = keyPair();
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

    // Retained before the durable exists: `deliverPolicy: 'all'` still counts it.
    publish('evt.api-usage.recorded.v1', apiUsage(atelierNordId, monthStart(0), 5));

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
    await startBilling({ apiCalls: true, automationRuns: true });
  });

  /** Starts Billing with the given metering flags, as a new deployment revision would. */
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

  async function meteringStarts(): Promise<
    readonly { metric: string; started_at: Date; consumer_created_at: string | null }[]
  > {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const result = await migrator.query<{
      metric: string;
      started_at: Date;
      consumer_created_at: string | null;
    }>('select metric, started_at, consumer_created_at from usage_metering_starts order by metric');
    return result.rows;
  }

  afterAll(async () => {
    try {
      await app?.close();
      await migrator?.end();
    } finally {
      vi.unstubAllEnvs();
      if (started) compose('down', '--volumes', '--remove-orphans');
    }
  });

  function service(): NestExpressApplication {
    if (app === undefined) throw new Error('Billing did not start.');
    return app;
  }

  async function usageOf(organizationId: string): Promise<request.Response> {
    const signer = await InternalTokenSigner.create({
      issuer: 'api-gateway',
      privateJwk: gateway.privateJwk,
    });
    const token = await signer.sign('billing-service', {
      actor: { type: 'user', id: camilleMartinId },
      organizationId,
    });
    return request(service().getHttpServer())
      .get('/internal/v1/billing/usage')
      .set('Authorization', `Bearer ${token}`);
  }

  async function counterRows(
    organizationId: string,
  ): Promise<readonly { metric: string; period_start: Date; used: number; version: number }[]> {
    const system = service().get<SystemTransactionRunner<DatabaseSchema>>(SystemTransactionRunner);
    const result = await system.run(
      (scope) =>
        scope.client.query(
          `select metric, period_start, used::int as used, version::int as version
             from usage_period_counters where organization_id = $1
            order by metric, period_start`,
          [organizationId],
        ),
      { readOnly: true },
    );
    return result.rows as { metric: string; period_start: Date; used: number; version: number }[];
  }

  async function processed(eventId: string): Promise<number> {
    const system = service().get<SystemTransactionRunner<DatabaseSchema>>(SystemTransactionRunner);
    const result = await system.run(
      (scope) =>
        scope.client.query(
          'select count(*)::int as count from processed_events where event_id = $1',
          [eventId],
        ),
      { readOnly: true },
    );
    return (result.rows[0] as { readonly count: number } | undefined)?.count ?? -1;
  }

  it('records a start with the identity of each registered durable', async () => {
    const starts = await meteringStarts();
    expect(starts.map(({ metric }) => metric)).toEqual(['api-calls', 'automation-runs']);
    for (const start of starts) expect(start.consumer_created_at).toEqual(expect.any(String));
  });

  it('counts each API usage record once, in the UTC month of its window start', async () => {
    const duplicate = apiUsage(atelierNordId, new Date(monthStart(0).getTime() + 60_000), 42);
    publish('evt.api-usage.recorded.v1', duplicate);
    publish('evt.api-usage.recorded.v1', duplicate);
    // The last window of the previous month closes at midnight and belongs to that month.
    const boundary = apiUsage(atelierNordId, new Date(monthStart(0).getTime() - 30_000), 7);
    publish('evt.api-usage.recorded.v1', boundary);

    await expect
      .poll(() => processed(String(boundary.id)), { timeout: 15_000, interval: 100 })
      .toBe(1);
    await expect
      .poll(() => processed(String(duplicate.id)), { timeout: 15_000, interval: 100 })
      .toBe(1);
    await expect
      .poll(
        async () =>
          (await counterRows(atelierNordId)).filter(({ metric }) => metric === 'api-calls'),
        { timeout: 15_000, interval: 250 },
      )
      .toEqual([
        { metric: 'api-calls', period_start: monthStart(-1), used: 7, version: 1 },
        { metric: 'api-calls', period_start: monthStart(0), used: 47, version: 2 },
      ]);
  });

  it('counts each automation execution once, in the UTC month it occurred', async () => {
    const duplicate = automationRun(atelierNordId, new Date(monthStart(0).getTime() + 1_000));
    publish('evt.automation.executed.v1', duplicate);
    publish('evt.automation.executed.v1', duplicate);
    publish('evt.automation.executed.v1', automationRun(atelierNordId, monthStart(0)));
    const previous = automationRun(atelierNordId, new Date(monthStart(0).getTime() - 1));
    publish('evt.automation.executed.v1', previous);

    await expect.poll(() => processed(String(previous.id)), { timeout: 15_000 }).toBe(1);
    await expect
      .poll(
        async () =>
          (await counterRows(atelierNordId)).filter(({ metric }) => metric === 'automation-runs'),
        { timeout: 15_000, interval: 250 },
      )
      .toEqual([
        { metric: 'automation-runs', period_start: monthStart(-1), used: 1, version: 1 },
        { metric: 'automation-runs', period_start: monthStart(0), used: 2, version: 2 },
      ]);
  });

  it('serves the Free counters of the current month with the Free allowances', async () => {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const starts = await migrator.query<{ metric: string; started_at: Date }>(
      'select metric, started_at from usage_metering_starts order by metric',
    );
    const since = (metric: string): string | undefined =>
      starts.rows.find((row) => row.metric === metric)?.started_at.toISOString();

    const response = await usageOf(atelierNordId);

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(GetBillingUsageInternalResponse.parse(response.body)).toEqual({
      period: { start: monthStart(0).toISOString(), end: monthStart(1).toISOString() },
      apiCalls: {
        used: 47,
        allowance: { kind: 'limited', limit: 10_000 },
        measuredSince: since('api-calls'),
      },
      automationRuns: {
        used: 2,
        allowance: { kind: 'unlimited' },
        measuredSince: since('automation-runs'),
      },
    });
  });

  it('serves the Team allowances and never shows another organization its counters', async () => {
    const system = service().get<SystemTransactionRunner<DatabaseSchema>>(SystemTransactionRunner);
    await system.run((scope) =>
      scope.client.query(
        `insert into stripe_subscription_snapshots (organization_id, plan, seats, storage_bytes)
         values ($1, 'team', 12, 100000000000)`,
        [teamOrganizationId],
      ),
    );
    const run = automationRun(teamOrganizationId, new Date(monthStart(0).getTime() + 5_000));
    publish('evt.automation.executed.v1', run);
    await expect.poll(() => processed(String(run.id)), { timeout: 15_000 }).toBe(1);

    const response = await usageOf(teamOrganizationId);

    expect(response.status).toBe(200);
    expect(GetBillingUsageInternalResponse.parse(response.body)).toMatchObject({
      apiCalls: { used: 0, allowance: { kind: 'limited', limit: 500_000 } },
      automationRuns: { used: 1, allowance: { kind: 'limited', limit: 10_000 } },
    });
  });

  it('keeps the counters of one organization out of another tenant transaction', async () => {
    const tenant = service().get<TenantTransactionRunner<DatabaseSchema>>(TenantTransactionRunner);
    const context = {
      organizationId: teamOrganizationId,
      actor: { type: 'user' as const, id: camilleMartinId },
      role: null,
      scopes: [],
    };
    const visible = await runWithOrganizationContext(context, () =>
      tenant.run(
        async (scope) =>
          (await scope.client.query('select distinct organization_id from usage_period_counters'))
            .rows,
        { readOnly: true },
      ),
    );
    expect(visible).toEqual([{ organization_id: teamOrganizationId }]);
    await expect(
      runWithOrganizationContext(context, () =>
        tenant.run((scope) =>
          scope.client.query(
            `insert into usage_period_counters (organization_id, metric, period_start, used)
             values ($1, 'api-calls', $2, 1)`,
            [atelierNordId, monthStart(0)],
          ),
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('refers Enterprise allowances to the contract with the recorded counters', async () => {
    const tenant = service().get<TenantTransactionRunner<DatabaseSchema>>(TenantTransactionRunner);
    const allowances = new GetMonthlyAllowances();
    const usage = new GetMonthlyUsage(
      new DrizzleMonthlyUsageRepository(tenant),
      { read: () => Promise.resolve(allowances.execute({ plan: 'enterprise' })) },
      { apiCalls: true, automationRuns: true },
      () => new Date(),
    );

    const result = await runWithOrganizationContext(
      {
        organizationId: atelierNordId,
        actor: { type: 'user', id: camilleMartinId },
        role: null,
        scopes: [],
      },
      () => usage.execute({ organizationId: atelierNordId }),
    );

    expect(result).toMatchObject({
      apiCalls: { used: 47, allowance: { kind: 'contract' } },
      automationRuns: { used: 2, allowance: { kind: 'contract' } },
    });
  });

  it('answers 503 while a metric has never been consumed', async () => {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const [start] = (
      await migrator.query<{ started_at: Date; consumer_created_at: string | null }>(
        `delete from usage_metering_starts where metric = 'automation-runs'
         returning started_at, consumer_created_at`,
      )
    ).rows;
    try {
      const response = await usageOf(atelierNordId);
      expect(response.status).toBe(503);
      expect(response.body).toMatchObject({ code: 'billing.unavailable' });
      expect(response.headers['cache-control']).toBe('private, no-store');
    } finally {
      await migrator.query(
        `insert into usage_metering_starts (metric, started_at, consumer_created_at)
         values ('automation-runs', $1, $2)`,
        [start?.started_at, start?.consumer_created_at],
      );
    }
  });
  it('answers 503 while a metric is not metered and keeps its start while its durable survives', async () => {
    const before = await meteringStarts();
    await startBilling({ apiCalls: true, automationRuns: false });

    const unavailable = await usageOf(atelierNordId);
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toMatchObject({ code: 'billing.unavailable' });
    expect(unavailable.headers['cache-control']).toBe('private, no-store');

    // An execution published while the consumer is stopped stays on the stream for its durable.
    const paused = automationRun(atelierNordId, new Date(monthStart(0).getTime() + 9_000));
    publish('evt.automation.executed.v1', paused);
    await startBilling({ apiCalls: true, automationRuns: true });

    await expect.poll(() => processed(String(paused.id)), { timeout: 15_000 }).toBe(1);
    expect(await meteringStarts()).toEqual(before);
    const response = await usageOf(atelierNordId);
    expect(response.status).toBe(200);
    expect(GetBillingUsageInternalResponse.parse(response.body).automationRuns).toMatchObject({
      used: 3,
      measuredSince: before
        .find(({ metric }) => metric === 'automation-runs')
        ?.started_at.toISOString(),
    });
  });

  it('restarts measuredSince when a durable was deleted and created again', async () => {
    const before = await meteringStarts();
    await app?.close();
    app = undefined;
    compose(
      'exec',
      '-T',
      'nats-streams',
      'nats',
      'consumer',
      'rm',
      'EVENTS',
      'billing-service__count-api-usage',
      '--force',
    );
    await startBilling({ apiCalls: true, automationRuns: true });

    const after = await meteringStarts();
    const apiBefore = before.find(({ metric }) => metric === 'api-calls');
    const apiAfter = after.find(({ metric }) => metric === 'api-calls');
    if (apiBefore === undefined || apiAfter === undefined) throw new Error('Missing start.');
    expect(apiAfter.consumer_created_at).not.toBe(apiBefore.consumer_created_at);
    expect(apiAfter.started_at.getTime()).toBeGreaterThan(apiBefore.started_at.getTime());
    expect(after.find(({ metric }) => metric === 'automation-runs')).toEqual(
      before.find(({ metric }) => metric === 'automation-runs'),
    );

    const response = await usageOf(atelierNordId);
    expect(response.status).toBe(200);
    // The new durable replays the retained stream; the receipt keeps each event id counted once.
    expect(GetBillingUsageInternalResponse.parse(response.body).apiCalls).toMatchObject({
      used: 47,
      measuredSince: apiAfter.started_at.toISOString(),
    });
  });
});

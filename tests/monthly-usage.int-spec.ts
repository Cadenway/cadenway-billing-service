import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';

import { GetBillingUsageInternalResponse } from '@cadenway/contracts/validators/internal/billing-service';
import { InternalTokenSigner, loadConfig, runWithOrganizationContext } from '@cadenway/nest-common';
import type { Ed25519PrivateJwk, Ed25519PublicJwk } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import { EventConsumers } from '@cadenway/nest-messaging';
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
import { JetStreamMeteringDurableAdapter } from '../src/modules/usage/infrastructure/adapters/jetstream/jetstream-metering-durable.adapter.js';
import { DrizzleMeteringStartRepository } from '../src/modules/usage/infrastructure/persistence/drizzle/repositories/monthly/drizzle-metering-start.repository.js';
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

interface CounterRow {
  readonly metric: string;
  readonly period_start: Date;
  readonly generation_start: Date;
  readonly used: number;
  readonly version: number;
}

interface StartRow {
  readonly metric: string;
  readonly started_at: Date;
  readonly consumer_created_at: string | null;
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

function deleteDurable(name: string): void {
  compose('exec', '-T', 'nats-streams', 'nats', 'consumer', 'rm', 'EVENTS', name, '--force');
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

function automationRun(organizationId: string, occurredAt: Date): Record<string, unknown> {
  const ruleId = randomUUID();
  return {
    id: randomUUID(),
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
  // Published before the durables exist, earlier in the month than their creation.
  const earlier = new Date(Math.max(monthStart(0).getTime(), Date.now() - 600_000));
  const retainedApiUsage = apiUsage(atelierNordId, earlier, 5);
  const retainedRun = automationRun(atelierNordId, earlier);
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

    publish('evt.api-usage.recorded.v1', retainedApiUsage);
    publish('evt.automation.executed.v1', retainedRun);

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

  afterAll(async () => {
    try {
      await app?.close();
      await migrator?.end();
    } finally {
      vi.unstubAllEnvs();
      if (started) compose('down', '--volumes', '--remove-orphans');
    }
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

  async function counterRows(organizationId: string, metric?: string): Promise<CounterRow[]> {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const client = await migrator.connect();
    try {
      await client.query('begin');
      await client.query("set local app.system_access = 'on'");
      const result = await client.query<CounterRow>(
        `select metric, period_start, generation_start, used::int as used, version::int as version
           from usage_period_counters
          where organization_id = $1 and ($2::text is null or metric = $2)
          order by metric, period_start, generation_start`,
        [organizationId, metric ?? null],
      );
      await client.query('commit');
      return result.rows;
    } finally {
      client.release();
    }
  }

  async function meteringStarts(): Promise<StartRow[]> {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const result = await migrator.query<StartRow>(
      'select metric, started_at, consumer_created_at from usage_metering_starts order by metric',
    );
    return result.rows;
  }

  async function startOf(metric: string): Promise<StartRow> {
    const start = (await meteringStarts()).find((row) => row.metric === metric);
    if (start === undefined) throw new Error(`No start for ${metric}.`);
    return start;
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

  it('starts measuring at the creation of each durable and leaves out retained earlier events', async () => {
    await expect.poll(() => processed(retainedApiUsage.id), { timeout: 15_000 }).toBe(1);
    await expect.poll(() => processed(retainedRun.id), { timeout: 15_000 }).toBe(1);

    const starts = await meteringStarts();
    expect(starts.map(({ metric }) => metric)).toEqual(['api-calls', 'automation-runs']);
    for (const start of starts) {
      if (start.consumer_created_at === null) throw new Error('No durable identity.');
      // The generation is the broker's creation time of the durable, to the millisecond.
      expect(start.started_at.getTime()).toBe(new Date(start.consumer_created_at).getTime());
      expect(start.started_at.getTime()).toBeGreaterThan(earlier.getTime());
    }
    expect(await counterRows(atelierNordId)).toEqual([]);

    const response = await usageOf(atelierNordId);
    expect(response.status).toBe(200);
    expect(GetBillingUsageInternalResponse.parse(response.body)).toMatchObject({
      apiCalls: { used: 0, measuredSince: starts[0]?.started_at.toISOString() },
      automationRuns: { used: 0, measuredSince: starts[1]?.started_at.toISOString() },
    });
  });

  it('counts each API usage record once, in the UTC month of its window start', async () => {
    const generation = (await startOf('api-calls')).started_at;
    const duplicate = apiUsage(atelierNordId, new Date(), 42);
    publish('evt.api-usage.recorded.v1', duplicate);
    publish('evt.api-usage.recorded.v1', duplicate);
    // The last window of the month closes at midnight and belongs to the month it started in.
    const lastWindow = apiUsage(atelierNordId, new Date(monthStart(1).getTime() - 30_000), 7);
    publish('evt.api-usage.recorded.v1', lastWindow);
    const nextMonth = apiUsage(atelierNordId, monthStart(1), 3);
    publish('evt.api-usage.recorded.v1', nextMonth);

    await expect.poll(() => processed(nextMonth.id), { timeout: 15_000 }).toBe(1);
    await expect
      .poll(() => counterRows(atelierNordId, 'api-calls'), { timeout: 15_000, interval: 250 })
      .toEqual([
        {
          metric: 'api-calls',
          period_start: monthStart(0),
          generation_start: generation,
          used: 49,
          version: 2,
        },
        {
          metric: 'api-calls',
          period_start: monthStart(1),
          generation_start: generation,
          used: 3,
          version: 1,
        },
      ]);
  });

  it('counts each automation execution once, from the start of its generation', async () => {
    const generation = (await startOf('automation-runs')).started_at;
    const duplicate = automationRun(atelierNordId, new Date());
    publish('evt.automation.executed.v1', duplicate);
    publish('evt.automation.executed.v1', duplicate);
    publish('evt.automation.executed.v1', automationRun(atelierNordId, new Date()));
    const beforeStart = automationRun(atelierNordId, new Date(generation.getTime() - 1));
    publish('evt.automation.executed.v1', beforeStart);

    await expect.poll(() => processed(beforeStart.id), { timeout: 15_000 }).toBe(1);
    await expect
      .poll(() => counterRows(atelierNordId, 'automation-runs'), {
        timeout: 15_000,
        interval: 250,
      })
      .toEqual([
        {
          metric: 'automation-runs',
          period_start: monthStart(0),
          generation_start: generation,
          used: 2,
          version: 2,
        },
      ]);
  });

  it('serves the Free counters of the current month with the Free allowances', async () => {
    const apiStart = await startOf('api-calls');
    const runStart = await startOf('automation-runs');

    const response = await usageOf(atelierNordId);

    expect(response.status).toBe(200);
    expect(response.headers['cache-control']).toBe('private, no-store');
    expect(GetBillingUsageInternalResponse.parse(response.body)).toEqual({
      period: { start: monthStart(0).toISOString(), end: monthStart(1).toISOString() },
      apiCalls: {
        used: 49,
        allowance: { kind: 'limited', limit: 10_000 },
        measuredSince: apiStart.started_at.toISOString(),
      },
      automationRuns: {
        used: 2,
        allowance: { kind: 'unlimited' },
        measuredSince: runStart.started_at.toISOString(),
      },
    });
  });

  it('reads measuredSince and the counter of the same generation together', async () => {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const runStart = await startOf('automation-runs');
    const client = await migrator.connect();
    try {
      await client.query('begin');
      await client.query("set local app.system_access = 'on'");
      await client.query(
        `insert into usage_period_counters
           (organization_id, metric, period_start, generation_start, used)
         values ($1, 'automation-runs', $2, $3, 999)`,
        [atelierNordId, monthStart(0), new Date(runStart.started_at.getTime() - 1_000)],
      );
      await client.query('commit');
    } finally {
      client.release();
    }

    const response = await usageOf(atelierNordId);

    expect(GetBillingUsageInternalResponse.parse(response.body).automationRuns).toMatchObject({
      used: 2,
      measuredSince: runStart.started_at.toISOString(),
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
    const run = automationRun(teamOrganizationId, new Date());
    publish('evt.automation.executed.v1', run);
    await expect.poll(() => processed(run.id), { timeout: 15_000 }).toBe(1);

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
            `insert into usage_period_counters
               (organization_id, metric, period_start, generation_start, used)
             values ($1, 'api-calls', $2, $2, 1)`,
            [atelierNordId, monthStart(0)],
          ),
        ),
      ),
    ).rejects.toMatchObject({ code: '42501' });
  });

  it('refers Enterprise allowances to the contract with the recorded counters', async () => {
    const tenant = service().get<TenantTransactionRunner<DatabaseSchema>>(TenantTransactionRunner);
    const system = service().get<SystemTransactionRunner<DatabaseSchema>>(SystemTransactionRunner);
    const allowances = new GetMonthlyAllowances();
    const usage = new GetMonthlyUsage(
      new DrizzleMonthlyUsageRepository(tenant),
      { read: () => Promise.resolve(allowances.execute({ plan: 'enterprise' })) },
      new JetStreamMeteringDurableAdapter(service().get(EventConsumers), {
        'api-calls': 'count-api-usage',
        'automation-runs': 'count-automation-runs',
      }),
      new DrizzleMeteringStartRepository(system),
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
      apiCalls: { used: 49, allowance: { kind: 'contract' } },
      automationRuns: { used: 2, allowance: { kind: 'contract' } },
    });
  });

  it('answers 503 while a metric is not metered, and changes nothing when the same durable resumes', async () => {
    const startsBefore = await meteringStarts();
    const apiBefore = await counterRows(atelierNordId, 'api-calls');
    await startBilling({ apiCalls: true, automationRuns: false });

    const unavailable = await usageOf(atelierNordId);
    expect(unavailable.status).toBe(503);
    expect(unavailable.body).toMatchObject({ code: 'billing.unavailable' });
    expect(unavailable.headers['cache-control']).toBe('private, no-store');

    // An execution published while the consumer is stopped stays on the stream for its durable.
    const paused = automationRun(atelierNordId, new Date());
    publish('evt.automation.executed.v1', paused);
    await startBilling({ apiCalls: true, automationRuns: true });

    await expect.poll(() => processed(paused.id), { timeout: 15_000 }).toBe(1);
    expect(await meteringStarts()).toEqual(startsBefore);
    expect(await counterRows(atelierNordId, 'api-calls')).toEqual(apiBefore);
    const response = await usageOf(atelierNordId);
    expect(response.status).toBe(200);
    expect(GetBillingUsageInternalResponse.parse(response.body).automationRuns).toMatchObject({
      used: 3,
      measuredSince: startsBefore[1]?.started_at.toISOString(),
    });
  });

  it('starts a new generation for a durable created again while Billing runs, erasing nothing', async () => {
    const before = await startOf('api-calls');
    const apiBefore = await counterRows(atelierNordId, 'api-calls');
    const runsBefore = await counterRows(atelierNordId, 'automation-runs');
    deleteDurable('billing-service__count-api-usage');

    // Delivered by the recreated durable before any read records its generation: it lands in
    // the previous generation and stays there.
    const inTransition = apiUsage(atelierNordId, new Date(), 13);
    publish('evt.api-usage.recorded.v1', inTransition);
    await expect.poll(() => processed(inTransition.id), { timeout: 60_000 }).toBe(1);
    expect(await startOf('api-calls')).toEqual(before);
    expect(await counterRows(atelierNordId, 'api-calls')).toEqual([
      { ...apiBefore[0], used: 62, version: 3 },
      apiBefore[1],
    ]);

    // The next read past the identity cache records the new generation.
    await expect
      .poll(
        async () => {
          const response = await usageOf(atelierNordId);
          if (response.status !== 200) return null;
          return GetBillingUsageInternalResponse.parse(response.body).apiCalls.measuredSince;
        },
        { timeout: 60_000, interval: 1_000 },
      )
      .not.toBe(before.started_at.toISOString());
    const after = await startOf('api-calls');
    expect(after.consumer_created_at).not.toBe(before.consumer_created_at);
    expect(after.started_at.getTime()).toBeGreaterThan(before.started_at.getTime());
    expect(
      GetBillingUsageInternalResponse.parse((await usageOf(atelierNordId)).body).apiCalls,
    ).toEqual({
      used: 0,
      allowance: { kind: 'limited', limit: 10_000 },
      measuredSince: after.started_at.toISOString(),
    });

    // A replica still caching the previous identity changes nothing.
    const system = service().get<SystemTransactionRunner<DatabaseSchema>>(SystemTransactionRunner);
    const stale = before.consumer_created_at;
    if (stale === null) throw new Error('No previous identity.');
    await expect(
      new DrizzleMeteringStartRepository(system).syncStart('api-calls', stale),
    ).resolves.toEqual(after.started_at);
    expect(await startOf('api-calls')).toEqual(after);
    expect(await counterRows(atelierNordId, 'api-calls')).toEqual([
      { ...apiBefore[0], used: 62, version: 3 },
      apiBefore[1],
    ]);
    expect(await counterRows(atelierNordId, 'automation-runs')).toEqual(runsBefore);

    const counted = apiUsage(atelierNordId, new Date(), 11);
    publish('evt.api-usage.recorded.v1', counted);
    await expect
      .poll(
        async () =>
          GetBillingUsageInternalResponse.parse((await usageOf(atelierNordId)).body).apiCalls.used,
        { timeout: 15_000, interval: 250 },
      )
      .toBe(11);
    expect(
      (await counterRows(atelierNordId, 'api-calls')).filter(
        ({ generation_start }) => generation_start.getTime() === after.started_at.getTime(),
      ),
    ).toEqual([
      {
        metric: 'api-calls',
        period_start: monthStart(0),
        generation_start: after.started_at,
        used: 11,
        version: 1,
      },
    ]);
  }, 150_000);

  it('starts a new generation at start-up when a durable was deleted while Billing stopped', async () => {
    const before = await startOf('automation-runs');
    const apiBefore = await startOf('api-calls');
    const runsBefore = await counterRows(atelierNordId, 'automation-runs');
    await app?.close();
    app = undefined;
    deleteDurable('billing-service__count-automation-runs');
    await startBilling({ apiCalls: true, automationRuns: true });

    const after = await startOf('automation-runs');
    expect(after.consumer_created_at).not.toBe(before.consumer_created_at);
    expect(after.started_at.getTime()).toBeGreaterThan(before.started_at.getTime());
    expect(await startOf('api-calls')).toEqual(apiBefore);
    expect(await counterRows(atelierNordId, 'automation-runs')).toEqual(runsBefore);
    const response = await usageOf(atelierNordId);
    expect(GetBillingUsageInternalResponse.parse(response.body).automationRuns).toMatchObject({
      used: 0,
      measuredSince: after.started_at.toISOString(),
    });
  });
});

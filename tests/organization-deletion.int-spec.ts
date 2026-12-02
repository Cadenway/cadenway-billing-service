import { execFileSync } from 'node:child_process';
import { createHash, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';

import {
  InternalHttpClient,
  InternalTokenSigner,
  loadConfig,
  runWithOrganizationContext,
} from '@cadenway/nest-common';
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
import { EraseDeletedOrganization } from '../src/modules/erasure/application/use-cases/commands/erasure/erase-deleted-organization/erase-deleted-organization.use-case.js';
import type { StripeCheckoutSession } from '../src/modules/payments/application/models/checkout/stripe-checkout-session.model.js';
import type { DeletionStripe } from '../src/modules/payments/application/models/erasure/deletion-stripe.model.js';
import type { CheckoutSessionFinder } from '../src/modules/payments/application/ports/outbound/providers/checkout/checkout-session-finder.port.js';
import type { CheckoutSessionExpirer } from '../src/modules/payments/application/ports/outbound/providers/checkout/checkout-session-expirer.port.js';
import type { StripeCheckoutSessionReader } from '../src/modules/payments/application/ports/outbound/providers/checkout/stripe-checkout-session-reader.port.js';
import { CancelDeletedOrganizationSubscription } from '../src/modules/payments/application/use-cases/commands/erasure/cancel-deleted-organization-subscription/cancel-deleted-organization-subscription.use-case.js';
import { EraseOrganizationPayments } from '../src/modules/payments/application/use-cases/commands/erasure/erase-organization-payments/erase-organization-payments.use-case.js';
import type { SubscriptionCancellationProvider } from '../src/modules/payments/application/ports/outbound/providers/subscriptions/subscription-cancellation-provider.port.js';
import { DrizzleStripeWebhookInboxWrites } from '../src/modules/payments/infrastructure/persistence/drizzle/repositories/webhooks/drizzle-stripe-webhook-inbox-writes.repository.js';
import { DrizzleCheckoutUnitOfWork } from '../src/modules/payments/infrastructure/persistence/drizzle/transactions/checkout/drizzle-checkout.unit-of-work.js';
import { DrizzleOrganizationPaymentsErasure } from '../src/modules/payments/infrastructure/persistence/drizzle/transactions/erasure/drizzle-organization-payments-erasure.transaction.js';
import { EraseOrganizationSalesRequests } from '../src/modules/sales/application/use-cases/commands/erasure/erase-organization-sales-requests/erase-organization-sales-requests.use-case.js';
import { DrizzleSalesRequestUnitOfWork } from '../src/modules/sales/infrastructure/persistence/drizzle/transactions/requests/drizzle-sales-request.unit-of-work.js';
import { CompleteOrganizationErasure } from '../src/modules/tombstones/application/use-cases/commands/erasure/complete-organization-erasure/complete-organization-erasure.use-case.js';
import { RecordErasedStripeReferences } from '../src/modules/tombstones/application/use-cases/commands/erasure/record-erased-stripe-references/record-erased-stripe-references.use-case.js';
import { RecoverDeletedOrganizations } from '../src/modules/tombstones/application/use-cases/commands/recovery/recover-deleted-organizations/recover-deleted-organizations.use-case.js';
import { ExcludeOrganizationWriters } from '../src/modules/tombstones/application/use-cases/commands/tombstones/exclude-organization-writers/exclude-organization-writers.use-case.js';
import { RecordOrganizationDeletion } from '../src/modules/tombstones/application/use-cases/commands/tombstones/record-organization-deletion/record-organization-deletion.use-case.js';
import { CheckDeletedStripeCheckout } from '../src/modules/tombstones/application/use-cases/queries/tombstones/check-deleted-stripe-checkout/check-deleted-stripe-checkout.use-case.js';
import { CheckDeletedStripeCustomer } from '../src/modules/tombstones/application/use-cases/queries/tombstones/check-deleted-stripe-customer/check-deleted-stripe-customer.use-case.js';
import { CheckOrganizationDeleted } from '../src/modules/tombstones/application/use-cases/queries/tombstones/check-organization-deleted/check-organization-deleted.use-case.js';
import { createOrganizationDeletedOrganizationsSource } from '../src/modules/tombstones/infrastructure/adapters/organization/organization-deleted-organizations.adapter.js';
import { DrizzleDeletionRecoveryCursor } from '../src/modules/tombstones/infrastructure/persistence/drizzle/repositories/recovery/drizzle-deletion-recovery-cursor.repository.js';
import { EraseOrganizationUsage } from '../src/modules/usage/application/use-cases/commands/erasure/erase-organization-usage/erase-organization-usage.use-case.js';

const composeFile = fileURLToPath(new URL('../compose.dev.yaml', import.meta.url));
const migrationsFolder = fileURLToPath(new URL('../migrations', import.meta.url));
const project = `cadenway-billing-deletion-test-${String(process.pid)}`;

/** Atelier Nord, deleted for good through `organization.deleted.v1`. */
const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
/** Studio Pivot, whose deletion Billing missed and recovers from the export. */
const studioPivotId = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50';
/** A Team organization deleted for good, with a Stripe subscription and rows in every module. */
const teamOrganizationId = '019a5f41-0000-7000-8000-000000000003';
/** An organization deleted for good while its Checkout session was still open. */
const checkoutOrganizationId = '019a5f41-0000-7000-8000-000000000005';
/** An organization that stays. */
const liveOrganizationId = '019a5f41-0000-7000-8000-000000000004';
/** Camille Martin (CM), the owner of Atelier Nord. */
const camilleMartinId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';

interface Keys {
  readonly publicJwk: Ed25519PublicJwk;
  readonly privateJwk: Ed25519PrivateJwk;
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

function organizationDeleted(organizationId: string, id = randomUUID()): Record<string, unknown> {
  return {
    id,
    occurredAt: '2027-01-01T10:00:05Z',
    organizationId,
    actor: { type: 'system', id: 'organization-service' },
    version: 6,
    deletionId: randomUUID(),
    deletionSequence: 2,
    ownerUserId: camilleMartinId,
    organization: { name: 'Atelier Nord' },
  };
}

function apiUsage(organizationId: string, calls: number): Record<string, unknown> {
  const windowStart = new Date();
  const windowEnd = new Date(windowStart.getTime() + 30_000);
  return {
    id: randomUUID(),
    occurredAt: windowEnd.toISOString(),
    organizationId,
    actor: { type: 'system', id: 'api-gateway' },
    version: 1,
    apiTokenId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71',
    windowStart: windowStart.toISOString(),
    windowEnd: windowEnd.toISOString(),
    calls,
  };
}

/** Reads the claims of the internal token of a request, without verifying it. */
function claimsOf(message: IncomingMessage): Record<string, unknown> {
  const token = message.headers.authorization?.replace(/^Bearer /u, '') ?? '';
  const payload = token.split('.')[1] ?? '';
  return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')) as Record<string, unknown>;
}

describe('deletion of an organization', () => {
  const gateway = keyPair('gateway-fixture');
  const organization = keyPair('organization-fixture');
  const billing = keyPair('billing-fixture');
  const exportRequests: { readonly cursor: string | null; readonly claims: unknown }[] = [];
  let organizationService: Server | undefined;
  let organizationUrl = '';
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

    // organization-service's export: Studio Pivot on the first page, nothing after it.
    organizationService = createServer((message, response) => {
      const url = new URL(message.url ?? '/', 'http://organization-service');
      if (url.pathname !== '/internal/v1/deleted-organizations') {
        response.writeHead(404).end();
        return;
      }
      const cursor = url.searchParams.get('cursor');
      exportRequests.push({ cursor, claims: claimsOf(message) });
      if (cursor === 'cursor-from-a-rotated-key') {
        response
          .writeHead(400, {
            'content-type': 'application/problem+json',
            'cache-control': 'private, no-store',
          })
          .end(
            JSON.stringify({
              type: 'about:blank',
              title: 'Bad Request',
              status: 400,
              code: 'request.invalid',
            }),
          );
        return;
      }
      const body =
        cursor === null
          ? {
              items: [
                {
                  organizationId: studioPivotId,
                  deletedAt: '2026-11-20T03:00:00Z',
                  ownerUserId: camilleMartinId,
                  organization: { name: 'Studio Pivot' },
                },
              ],
              nextCursor: 'cursor-after-studio-pivot',
            }
          : { items: [], nextCursor: null };
      response
        .writeHead(200, {
          'content-type': 'application/json',
          'cache-control': 'private, no-store',
        })
        .end(JSON.stringify(body));
    });
    await new Promise<void>((resolve) => organizationService?.listen(0, '127.0.0.1', resolve));
    const organizationPort = (organizationService.address() as AddressInfo).port;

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
      'ORGANIZATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS',
      JSON.stringify(organization.publicJwk),
    );
    organizationUrl = `http://127.0.0.1:${String(organizationPort)}`;
    vi.stubEnv('ORGANIZATION_SERVICE_URL', organizationUrl);
    vi.stubEnv('INTERNAL_TOKEN_PRIVATE_JWK', JSON.stringify(billing.privateJwk));
    vi.stubEnv('BILLING_API_USAGE_METERING_ENABLED', 'true');
    vi.stubEnv('BILLING_AUTOMATION_RUN_METERING_ENABLED', 'true');
    vi.stubEnv('BILLING_ORGANIZATION_DELETION_ENABLED', 'true');
    const next = await createBillingApplication(loadConfig(appConfigSchema), AppModule, {
      write: (): void => undefined,
    });
    await next.listen(0, '127.0.0.1');
    app = next;
  });

  afterAll(async () => {
    try {
      await app?.close();
      await migrator?.end();
      await new Promise((resolve) => organizationService?.close(resolve));
    } finally {
      vi.unstubAllEnvs();
      if (started) compose('down', '--volumes', '--remove-orphans');
    }
  });

  function service(): NestExpressApplication {
    if (app === undefined) throw new Error('Billing did not start.');
    return app;
  }

  /** Runs a statement as the migrator role in the system scope of the row-level security. */
  async function asSystem<T extends pg.QueryResultRow>(
    sql: string,
    values: readonly unknown[] = [],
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

  /** Runs statements as the migrator role in the tenant scope of an organization. */
  async function asTenant(
    organizationId: string,
    statements: readonly (readonly [string, readonly unknown[]])[],
  ): Promise<void> {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const client = await migrator.connect();
    try {
      await client.query('begin');
      await client.query("select set_config('app.organization_id', $1, true)", [organizationId]);
      for (const [sql, values] of statements) await client.query(sql, [...values]);
      await client.query('commit');
    } finally {
      client.release();
    }
  }

  async function tombstone(organizationId: string): Promise<Record<string, unknown> | undefined> {
    const [row] = await asSystem(
      `select source, event_id, erasure_key, stripe_customer_id, erased_at is not null as erased
       from organization_tombstones where organization_id = $1`,
      [organizationId],
    );
    return row;
  }

  async function processed(eventId: unknown): Promise<number> {
    const [row] = await asSystem<{ readonly count: number }>(
      'select count(*)::int as count from processed_events where event_id = $1',
      [String(eventId)],
    );
    return row?.count ?? -1;
  }

  /** Counts the rows of each Billing table of an organization. */
  async function rowsOf(organizationId: string): Promise<Record<string, number>> {
    const tables = [
      'stripe_bindings',
      'stripe_subscription_snapshots',
      'stripe_reconciliation_receipts',
      'subscription_records',
      'subscription_requests',
      'stripe_checkout_attempts',
      'stripe_checkout_receipts',
      'stripe_webhook_inbox',
      'usage_organizations',
      'usage_generations',
      'usage_observations',
      'usage_threshold_intents',
      'usage_period_counters',
      'usage_monthly_thresholds',
      'sales_requests',
      'sales_request_keys',
      'idempotency_keys',
      'event_versions',
    ];
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    // Counted in the organization's tenant scope: some tables admit no system read.
    const client = await migrator.connect();
    const counts: Record<string, number> = {};
    try {
      await client.query('begin');
      await client.query("select set_config('app.organization_id', $1, true)", [organizationId]);
      for (const table of tables) {
        const result = await client.query<{ readonly count: number }>(
          `select count(*)::int as count from ${table} where organization_id = $1`,
          [organizationId],
        );
        counts[table] = result.rows[0]?.count ?? -1;
      }
      await client.query('commit');
    } finally {
      client.release();
    }
    return counts;
  }

  async function signed(
    issuer: string,
    keys: Keys,
    organizationId: string,
    path: string,
  ): Promise<request.Response> {
    const signer = await InternalTokenSigner.create({ issuer, privateJwk: keys.privateJwk });
    const token = await signer.sign('billing-service', {
      actor: { type: 'system', id: issuer },
      organizationId,
    });
    return request(service().getHttpServer()).get(path).set('Authorization', `Bearer ${token}`);
  }

  it('records the tombstone of organization.deleted.v1 once and drops every later event', async () => {
    const before = apiUsage(atelierNordId, 120);
    publish('evt.api-usage.recorded.v1', before);
    await expect.poll(() => processed(before.id), { timeout: 15_000 }).toBe(1);
    expect((await rowsOf(atelierNordId)).usage_period_counters).toBe(1);

    const deleted = organizationDeleted(atelierNordId);
    publish('evt.organization.deleted.v1', deleted);
    publish('evt.organization.deleted.v1', deleted);
    // A second final deletion of the same organization changes nothing either.
    const repeated = organizationDeleted(atelierNordId);
    publish('evt.organization.deleted.v1', repeated);
    await expect.poll(() => processed(repeated.id), { timeout: 15_000 }).toBe(1);
    expect(await tombstone(atelierNordId)).toMatchObject({
      source: 'event',
      event_id: deleted.id,
      erasure_key: deleted.id,
    });

    // Later source events are acknowledged without recreating any row.
    const after = apiUsage(atelierNordId, 50);
    publish('evt.api-usage.recorded.v1', after);
    await expect.poll(() => processed(after.id), { timeout: 15_000 }).toBe(1);

    // The erasure worker cancels nothing (no binding) and erases the counter of the month.
    await expect
      .poll(async () => (await tombstone(atelierNordId))?.erased, {
        timeout: 40_000,
        interval: 500,
      })
      .toBe(true);
    const rows = await rowsOf(atelierNordId);
    expect(Object.values(rows).every((count) => count === 0)).toBe(true);

    const late = apiUsage(atelierNordId, 10);
    publish('evt.api-usage.recorded.v1', late);
    await expect.poll(() => processed(late.id), { timeout: 15_000 }).toBe(1);
    expect((await rowsOf(atelierNordId)).usage_period_counters).toBe(0);
  }, 120_000);

  it('writes no Checkout dispatch, inbox admission or sales request once the tombstone exists', async () => {
    await expect.poll(() => tombstone(atelierNordId), { timeout: 15_000 }).toBeDefined();
    const tenant = service().get<TenantTransactionRunner<DatabaseSchema>>(TenantTransactionRunner);
    const check = service().get(CheckOrganizationDeleted, { strict: false });
    const tombstones = {
      isDeleted: (organizationId: string) => check.execute({ organizationId }),
    };
    const checkout = new DrizzleCheckoutUnitOfWork(tenant, 'a'.repeat(64), undefined, tombstones);
    const inbox = new DrizzleStripeWebhookInboxWrites(tenant, tombstones);
    const sales = new DrizzleSalesRequestUnitOfWork(
      tenant,
      { append: () => Promise.reject(new Error('Nothing is published.')) },
      tombstones,
    );

    await asBillingIn(atelierNordId, async () => {
      await expect(
        checkout.claim({
          organizationId: atelierNordId,
          actorId: camilleMartinId,
          idempotencyKey: 'checkout-after-deletion',
          plan: 'team',
        }),
      ).resolves.toEqual({ status: 'unavailable' });
      await expect(
        checkout.saveRequest(atelierNordId, randomUUID(), {
          organizationId: atelierNordId,
          providerKey: 'checkout_after_deletion',
          priceId: 'price_team_fixture',
          quantity: 3,
          successUrl: 'https://app.example.test/ok',
          cancelUrl: 'https://app.example.test/cancel',
          expiresAt: Math.floor(Date.now() / 1_000) + 7_200,
        }),
      ).resolves.toBeNull();
      // Acknowledged without being recorded.
      await expect(
        inbox.enqueue({
          kind: 'subscription',
          organizationId: atelierNordId,
          eventId: 'evt_after_deletion',
          customerId: 'cus_after_deletion',
          subscriptionId: 'sub_after_deletion',
        }),
      ).resolves.toBe(true);
      await expect(
        sales.begin({
          organizationId: atelierNordId,
          actorId: camilleMartinId,
          idempotencyKey: 'sales-after-deletion',
          body: '{}',
        }),
      ).rejects.toThrow();
    });
    const rows = await rowsOf(atelierNordId);
    expect([
      rows.stripe_checkout_attempts,
      rows.stripe_webhook_inbox,
      rows.sales_request_keys,
      rows.sales_requests,
    ]).toEqual([0, 0, 0, 0]);
  });

  it('makes the erasure wait for a writer that passed its tombstone check', async () => {
    if (migrator === undefined) throw new Error('PostgreSQL did not start.');
    const tenant = service().get<TenantTransactionRunner<DatabaseSchema>>(TenantTransactionRunner);
    const exclude = service().get(ExcludeOrganizationWriters, { strict: false });
    const erasure = new DrizzleOrganizationPaymentsErasure(tenant, (organizationId) =>
      exclude.execute({ organizationId }),
    );
    // A writer holds the shared deletion lock of Atelier Nord in an open transaction.
    const writer = await migrator.connect();
    try {
      await writer.query('begin');
      await writer.query('select pg_advisory_xact_lock_shared(hashtextextended($1, 0))', [
        `billing.organization-deletion:${atelierNordId}`,
      ]);
      let settled = false;
      const reading = asBillingIn(atelierNordId, () =>
        erasure.readDeletionState(atelierNordId),
      ).finally(() => {
        settled = true;
      });
      await new Promise((resolve) => setTimeout(resolve, 500));
      expect(settled).toBe(false);
      await writer.query('commit');
      await expect(reading).resolves.toMatchObject({ kind: 'ready', binding: null });
    } finally {
      writer.release();
    }
  });

  it('answers 503 for the entitlement and the quota status of a deleted organization', async () => {
    const live = await signed(
      'organization-service',
      organization,
      liveOrganizationId,
      '/internal/v1/billing/entitlement',
    );
    expect(live.status).toBe(200);

    await expect.poll(() => tombstone(atelierNordId), { timeout: 15_000 }).toBeDefined();
    const entitlement = await signed(
      'organization-service',
      organization,
      atelierNordId,
      '/internal/v1/billing/entitlement',
    );
    expect(entitlement.status).toBe(503);
    expect(entitlement.body).toMatchObject({ code: 'billing.unavailable' });
    expect(entitlement.headers['cache-control']).toBe('private, no-store');

    const quota = await signed(
      'api-gateway',
      gateway,
      atelierNordId,
      '/internal/v1/billing/quota-status',
    );
    expect(quota.status).toBe(503);
    expect(quota.body).toMatchObject({ code: 'billing.unavailable' });
    expect(quota.headers['cache-control']).toBe('private, no-store');
  });

  it('recovers missed deletions from the export as billing-service with a stored cursor', async () => {
    await expect
      .poll(() => tombstone(studioPivotId), { timeout: 30_000, interval: 500 })
      .toMatchObject({ source: 'recovery', event_id: null });
    const [cursor] = await asSystem(
      `select cursor, completed_at is not null as completed from organization_deletion_recovery`,
    );
    expect(cursor).toEqual({ cursor: 'cursor-after-studio-pivot', completed: true });
    expect(exportRequests.slice(0, 2).map((page) => page.cursor)).toEqual([
      null,
      'cursor-after-studio-pivot',
    ]);
    expect(exportRequests[0]?.claims).toMatchObject({
      iss: 'billing-service',
      aud: 'organization-service',
    });
    expect(JSON.stringify(exportRequests[0]?.claims)).not.toContain(studioPivotId);
  });

  it('starts the scan again from the first page when organization-service refuses the cursor', async () => {
    const system = service().get<SystemTransactionRunner<DatabaseSchema>>(SystemTransactionRunner);
    const signer = await InternalTokenSigner.create({
      issuer: 'billing-service',
      privateJwk: billing.privateJwk,
    });
    const scanStartedAt = new Date(Date.now() - 60_000);
    await asSystem(
      `update organization_deletion_recovery
       set cursor = 'cursor-from-a-rotated-key', scan_started_at = $1`,
      [scanStartedAt],
    );
    const record = service().get(RecordOrganizationDeletion, { strict: false });
    const recovery = new RecoverDeletedOrganizations(
      createOrganizationDeletedOrganizationsSource(
        new InternalHttpClient({
          service: 'organization-service',
          baseUrl: organizationUrl,
          signer,
        }),
      ),
      new DrizzleDeletionRecoveryCursor(system),
      {
        execute: (input) =>
          runWithOrganizationContext(
            {
              organizationId: input.organizationId,
              actor: { type: 'system', id: 'billing-service' },
              role: null,
              scopes: [],
            },
            () => record.execute(input),
          ),
      },
    );
    const before = exportRequests.length;

    // Studio Pivot is known already: the restarted scan records nothing twice.
    await expect(
      runWithOrganizationContext(
        {
          organizationId: null,
          actor: { type: 'system', id: 'billing-service' },
          role: null,
          scopes: [],
        },
        () => recovery.execute(),
      ),
    ).resolves.toBe(0);
    expect(exportRequests.slice(before).map((page) => page.cursor)).toEqual([
      'cursor-from-a-rotated-key',
      null,
      'cursor-after-studio-pivot',
    ]);
    const [row] = await asSystem<{ readonly cursor: string; readonly scan_started_at: Date }>(
      'select cursor, scan_started_at from organization_deletion_recovery',
    );
    expect(row?.cursor).toBe('cursor-after-studio-pivot');
    expect(row?.scan_started_at.getTime()).toBeGreaterThan(scanStartedAt.getTime());
  });

  /** Fake Stripe of a deletion: sessions answer in turn, the last answer repeats. */
  function fakeStripe(sessions: Readonly<Record<string, readonly StripeCheckoutSession[]>>) {
    const reads = new Map<string, number>();
    const cancel = vi
      .fn<SubscriptionCancellationProvider['cancel']>()
      .mockResolvedValueOnce('uncertain')
      .mockResolvedValue('applied');
    const readStatus = vi
      .fn<SubscriptionCancellationProvider['readStatus']>()
      .mockResolvedValue('canceled');
    const expire = vi.fn<CheckoutSessionExpirer['expire']>((sessionId) =>
      Promise.resolve(sessionId === 'cs_test_team_paid' ? 'refused' : 'applied'),
    );
    const read = vi.fn<StripeCheckoutSessionReader['retrieve']>((sessionId) => {
      const answers = sessions[sessionId] ?? [];
      const index = reads.get(sessionId) ?? 0;
      reads.set(sessionId, index + 1);
      const answer = answers[Math.min(index, answers.length - 1)];
      return answer === undefined
        ? Promise.reject(new Error('unknown session'))
        : Promise.resolve(answer);
    });
    const find = vi.fn<CheckoutSessionFinder['find']>(() =>
      Promise.resolve({ status: 'unknown' as const }),
    );
    const ports: DeletionStripe = {
      subscriptions: { cancel, readStatus },
      checkouts: { find, read, expire },
    };
    return { cancel, expire, ports };
  }

  /**
   * The erasure of one deleted organization with the application's modules and a fake Stripe;
   * `crash` makes the process stop right after the first Payments batch.
   */
  function erasureWith(
    ports: DeletionStripe,
    crash = false,
  ): {
    readonly erase: EraseDeletedOrganization;
    readonly payments: EraseOrganizationPayments;
  } {
    const tenant = service().get<TenantTransactionRunner<DatabaseSchema>>(TenantTransactionRunner);
    const check = service().get(CheckOrganizationDeleted, { strict: false });
    const payments = service().get(EraseOrganizationPayments, { strict: false });
    const usage = service().get(EraseOrganizationUsage, { strict: false });
    const sales = service().get(EraseOrganizationSalesRequests, { strict: false });
    const references = service().get(RecordErasedStripeReferences, { strict: false });
    const complete = service().get(CompleteOrganizationErasure, { strict: false });
    const exclude = service().get(ExcludeOrganizationWriters, { strict: false });
    const cancellation = new CancelDeletedOrganizationSubscription(
      new DrizzleOrganizationPaymentsErasure(tenant, (organizationId) =>
        exclude.execute({ organizationId }),
      ),
      ports,
      { isDeleted: (organizationId) => check.execute({ organizationId }) },
    );
    return {
      payments,
      erase: new EraseDeletedOrganization(
        {
          cancel: (organizationId, erasureKey) =>
            cancellation.execute({ organizationId, erasureKey }),
        },
        {
          recordStripeReferences: (organizationId, kept) =>
            references.execute({ organizationId, ...kept }),
          complete: (organizationId) => complete.execute({ organizationId }),
        },
        [
          {
            owner: 'payments',
            erase: async (organizationId) => {
              const result = await payments.execute({ organizationId });
              if (crash) throw new Error('The process stopped.');
              return result;
            },
          },
          { owner: 'usage', erase: (organizationId) => usage.execute({ organizationId }) },
          { owner: 'sales', erase: (organizationId) => sales.execute({ organizationId }) },
        ],
      ),
    };
  }

  function asBillingIn<T>(organizationId: string, work: () => Promise<T>): Promise<T> {
    return runWithOrganizationContext(
      { organizationId, actor: { type: 'system', id: 'billing-service' }, role: null, scopes: [] },
      work,
    );
  }

  /** A Checkout reservation sent to Stripe, resolved or not. */
  function checkoutAttempt(
    organizationId: string,
    providerKey: string,
    sessionId: string,
    resolved: boolean,
  ): readonly [string, readonly unknown[]] {
    return [
      `insert into stripe_checkout_attempts
         (organization_id, actor_id, key_digest, plan, provider_key, provider_started_at,
          provider_session_id, price_id, quantity, success_url, cancel_url, resolved_at)
       values ($1, $2, $3, 'team', $4, now(), $5, 'price_team_fixture', 3,
               'https://app.example.test/ok', 'https://app.example.test/cancel',
               case when $6 then now() end)`,
      [
        organizationId,
        camilleMartinId,
        createHash('sha256').update(providerKey).digest('hex'),
        providerKey,
        sessionId,
        resolved,
      ],
    ];
  }

  it('ends every Stripe subscription, a Checkout completed meanwhile included, then erases every row in resumable batches', async () => {
    const generation = '019a5f41-0000-7000-8000-0000000000aa';
    const monthStart = new Date(
      Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth(), 1),
    ).toISOString();
    const receipts: (readonly [string, readonly unknown[]])[] = [];
    for (let index = 0; index < 620; index += 1) {
      receipts.push([
        'insert into stripe_reconciliation_receipts (organization_id, event_id) values ($1, $2)',
        [teamOrganizationId, `evt_team_${String(index)}`],
      ]);
    }
    await asTenant(teamOrganizationId, [
      [
        `insert into stripe_bindings (organization_id, customer_id, subscription_id)
         values ($1, 'cus_team_fixture', 'sub_team_fixture')`,
        [teamOrganizationId],
      ],
      [
        `insert into stripe_subscription_snapshots (organization_id, plan, seats, storage_bytes)
         values ($1, 'team', 18, 100000000000)`,
        [teamOrganizationId],
      ],
      ...receipts,
      checkoutAttempt(teamOrganizationId, 'checkout_team_old', 'cs_test_team_old', true),
      checkoutAttempt(teamOrganizationId, 'checkout_team_paid', 'cs_test_team_paid', false),
      ['insert into usage_organizations (organization_id) values ($1)', [teamOrganizationId]],
      [
        'insert into usage_generations (organization_id, id) values ($1, $2)',
        [teamOrganizationId, generation],
      ],
      [
        `insert into usage_period_counters
           (organization_id, metric, period_start, generation_start, used)
         values ($1, 'automation-runs', $2, $2, 40)`,
        [teamOrganizationId, monthStart],
      ],
      [
        `insert into sales_requests
           (id, organization_id, requester_id, plan, current_plan, seats_in_use, event_id)
         values ($1, $2, $3, 'enterprise', 'team', 18, $4)`,
        [randomUUID(), teamOrganizationId, camilleMartinId, randomUUID()],
      ],
    ]);
    const deleted = organizationDeleted(teamOrganizationId);
    publish('evt.organization.deleted.v1', deleted);
    await expect.poll(() => tombstone(teamOrganizationId), { timeout: 15_000 }).toBeDefined();

    // Stripe, faked: the open Checkout completed while the deletion ran, so expiring it is
    // refused and its new subscription must end too; the first cancellation times out.
    const { cancel, expire, ports } = fakeStripe({
      cs_test_team_paid: [
        { status: 'pending' },
        {
          status: 'complete',
          sessionId: 'cs_test_team_paid',
          providerKey: 'checkout_team_paid',
          liveMode: false,
          customerId: 'cus_team_fixture',
          subscriptionId: 'sub_team_checkout',
          priceId: 'price_team_fixture',
          quantity: 3,
        },
      ],
    });
    const { erase } = erasureWith(ports);
    const crashing = erasureWith(ports, true).erase;
    const input = { organizationId: teamOrganizationId, erasureKey: String(deleted.id) };
    const key = `billing_deletion_${String(deleted.id)}`;

    // An uncertain cancellation erases nothing.
    await expect(asBillingIn(teamOrganizationId, () => erase.execute(input))).resolves.toBe(
      'deferred',
    );
    expect(expire).toHaveBeenCalledWith('cs_test_team_paid', `${key}:cs_test_team_paid:expire`);
    expect((await rowsOf(teamOrganizationId)).stripe_bindings).toBe(1);
    expect((await rowsOf(teamOrganizationId)).stripe_checkout_attempts).toBe(2);
    expect((await rowsOf(teamOrganizationId)).stripe_reconciliation_receipts).toBe(620);

    // The retry resends the same requests and ends both subscriptions; the process then stops
    // after one batch: 500 receipts go, the binding they reference stays.
    await expect(asBillingIn(teamOrganizationId, () => crashing.execute(input))).rejects.toThrow();
    expect((await rowsOf(teamOrganizationId)).stripe_reconciliation_receipts).toBe(120);
    expect((await rowsOf(teamOrganizationId)).stripe_bindings).toBe(1);

    // The next attempt resumes: the bound subscription is read ended again, the rest is erased.
    await expect(asBillingIn(teamOrganizationId, () => erase.execute(input))).resolves.toBe(
      'erased',
    );
    expect(cancel.mock.calls.map(([call]) => [call.subscriptionId, call.providerKey])).toEqual([
      ['sub_team_fixture', `${key}:sub_team_fixture`],
      ['sub_team_checkout', `${key}:sub_team_checkout`],
      ['sub_team_fixture', `${key}:sub_team_fixture`],
      ['sub_team_checkout', `${key}:sub_team_checkout`],
      ['sub_team_fixture', `${key}:sub_team_fixture`],
    ]);
    const rows = await rowsOf(teamOrganizationId);
    expect(Object.entries(rows).filter(([, count]) => count !== 0)).toEqual([]);
    expect(await tombstone(teamOrganizationId)).toMatchObject({
      stripe_customer_id: 'cus_team_fixture',
      erased: true,
    });
    expect(
      await asSystem(
        `select provider_key, session_id from organization_tombstone_checkouts
         where organization_id = $1 order by provider_key`,
        [teamOrganizationId],
      ),
    ).toEqual([
      { provider_key: 'checkout_team_old', session_id: 'cs_test_team_old' },
      { provider_key: 'checkout_team_paid', session_id: 'cs_test_team_paid' },
    ]);

    // Idempotent: nothing left to end or erase, and Stripe is not called again.
    await expect(asBillingIn(teamOrganizationId, () => erase.execute(input))).resolves.toBe(
      'erased',
    );
    expect(cancel).toHaveBeenCalledTimes(5);

    // Later Stripe deliveries for that customer are recognised as those of a deleted organization.
    const customers = service().get(CheckDeletedStripeCustomer, { strict: false });
    await expect(customers.execute({ customerId: 'cus_team_fixture' })).resolves.toBe(true);
    await expect(customers.execute({ customerId: 'cus_unknown_fixture' })).resolves.toBe(false);
  }, 120_000);

  it('expires the open Checkout of a deleted organization and acknowledges its late deliveries', async () => {
    await asTenant(checkoutOrganizationId, [
      checkoutAttempt(
        checkoutOrganizationId,
        'checkout_open_fixture',
        'cs_test_open_fixture',
        false,
      ),
    ]);
    const deleted = organizationDeleted(checkoutOrganizationId);
    publish('evt.organization.deleted.v1', deleted);
    await expect.poll(() => tombstone(checkoutOrganizationId), { timeout: 15_000 }).toBeDefined();

    const { cancel, expire, ports } = fakeStripe({
      cs_test_open_fixture: [
        { status: 'pending' },
        {
          status: 'expired',
          sessionId: 'cs_test_open_fixture',
          providerKey: 'checkout_open_fixture',
          liveMode: false,
        },
      ],
    });
    const { erase } = erasureWith(ports);
    await expect(
      asBillingIn(checkoutOrganizationId, () =>
        erase.execute({ organizationId: checkoutOrganizationId, erasureKey: String(deleted.id) }),
      ),
    ).resolves.toBe('erased');
    expect(expire).toHaveBeenCalledExactlyOnceWith(
      'cs_test_open_fixture',
      `billing_deletion_${String(deleted.id)}:cs_test_open_fixture:expire`,
    );
    expect(cancel).not.toHaveBeenCalled();
    expect((await rowsOf(checkoutOrganizationId)).stripe_checkout_attempts).toBe(0);

    // The `checkout.session.expired` the expiry causes arrives after the erasure: acknowledged.
    const checkouts = service().get(CheckDeletedStripeCheckout, { strict: false });
    await expect(
      checkouts.execute({ providerKey: 'checkout_open_fixture', sessionId: null }),
    ).resolves.toBe(true);
    await expect(
      checkouts.execute({ providerKey: null, sessionId: 'cs_test_open_fixture' }),
    ).resolves.toBe(true);
    await expect(
      checkouts.execute({ providerKey: 'checkout_unknown_fixture', sessionId: 'cs_test_unknown' }),
    ).resolves.toBe(false);
  }, 120_000);
});

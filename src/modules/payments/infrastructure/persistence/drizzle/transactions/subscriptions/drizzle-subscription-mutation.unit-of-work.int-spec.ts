import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { resolve } from 'node:path';

import {
  eventSchemas as billingEvents,
  SUBSCRIPTION_CHANGED_V1,
  SUBSCRIPTION_CHANGED_V2,
} from '@cadenway/contracts/events/billing-service';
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

import type { MutationClaim } from '../../../../../application/models/subscriptions/mutation-claim.model.js';
import type { MutationRequest } from '../../../../../application/models/subscriptions/mutation-request.model.js';
import { committedResponse } from '../../../../../application/services/subscriptions/subscription-mutation-response.service.js';
import { decideSeatCoverage } from '../../../../../domain/policies/subscriptions/seat-coverage.policy.js';
import { decideSeatChange } from '../../../../../domain/policies/subscriptions/subscription-mutation.policy.js';
import { resolveMutationOutcome } from '../../../../../domain/policies/subscriptions/mutation-outcome.policy.js';
import { syncSubscriptionRecord } from '../../../../../domain/policies/subscriptions/subscription-record-sync.policy.js';
import type { ObservedSubscription } from '../../../../../domain/value-objects/subscriptions/observed-subscription.value-object.js';
import { StripeEntitlementOutbox } from '../../../../messaging/outbox/subscriptions/stripe-entitlement-outbox.adapter.js';
import { SubscriptionRecordOutbox } from '../../../../messaging/outbox/subscriptions/subscription-record-outbox.adapter.js';
import { DrizzleSeatCoverageCandidates } from '../../repositories/subscriptions/drizzle-seat-coverage-candidates.repository.js';
import { DrizzleFreeEntitlementMigration } from './drizzle-free-entitlement-migration.transaction.js';
import { DrizzleSubscriptionMutationUnitOfWork } from './drizzle-subscription-mutation.unit-of-work.js';
import { DrizzleSubscriptionRecordBackfill } from './drizzle-subscription-record-backfill.transaction.js';
import { StripeEntitlementOutboxFence } from './stripe-entitlement-outbox-fence.transaction.js';

const project = `cadenway-billing-mutation-test-${String(process.pid)}`;
const owner = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30';
const periodStart = new Date('2026-03-01T00:00:00Z');
const renewal = new Date('2027-03-01T00:00:00Z');
const legacy = { plan: 'free', seatLimit: 5, storageByteLimit: 2_000_000_000, version: 0 } as const;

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

/** Validates every payload with the generated contract schema, then stores it as the kit would. */
const validatingWriter: Pick<OutboxWriter, 'append'> = {
  append: async (scope, _schemas, name, payload) => {
    const event = { id: randomUUID(), occurredAt: new Date().toISOString(), ...payload };
    const schema =
      name === SUBSCRIPTION_CHANGED_V2
        ? billingEvents[SUBSCRIPTION_CHANGED_V2]
        : billingEvents[SUBSCRIPTION_CHANGED_V1];
    schema.parse(event);
    await scope.client.query(
      `insert into outbox_events (id, event_name, subject, stream, organization_id, payload)
       values ($1, $2, $3, 'EVENTS', $4, $5)`,
      [event.id, name, `evt.${name}`, scope.organizationId, JSON.stringify(event)],
    );
    return { id: event.id, occurredAt: event.occurredAt };
  },
};

describe('subscription mutation reservations on PostgreSQL', () => {
  let migrator: pg.Pool | undefined;
  let application: pg.Pool | undefined;
  let tenant: TenantTransactionRunner<DatabaseSchema>;
  let work: DrizzleSubscriptionMutationUnitOfWork;
  let started = false;
  const inTenant = <T>(organizationId: string, run: () => Promise<T>): Promise<T> =>
    runWithOrganizationContext(context(organizationId), run);

  async function atelierNord(): Promise<string> {
    const organizationId = randomUUID();
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const suffix = organizationId.replaceAll('-', '');
        await client.query(
          'insert into stripe_bindings (organization_id, customer_id, subscription_id) values ($1, $2, $3)',
          [organizationId, `cus_${suffix}`, `sub_${suffix}`],
        );
        await client.query(
          `insert into stripe_subscription_snapshots
             (organization_id, plan, seats, storage_bytes, version) values ($1, 'team', 25, 100000000000, 3)`,
          [organizationId],
        );
        await client.query(
          `insert into subscription_records (organization_id, version, plan, status, price_id,
             price_interval, price_unit_amount, price_currency, period_start, period_end, seat_quantity)
           values ($1, 7, 'team', 'active', 'price_team_year', 'year', 6000, 'EUR', $2, $3, 25)`,
          [organizationId, periodStart, renewal],
        );
      }),
    );
    return organizationId;
  }

  function seats(
    organizationId: string,
    key: string,
    quantity: number,
    ifMatch = 7,
  ): MutationRequest {
    return {
      organizationId,
      actorId: owner,
      operation: 'update-seats',
      idempotencyKey: key,
      body: JSON.stringify({ quantity }),
      ifMatch,
    };
  }

  function reserve(request: MutationRequest, quantity: number) {
    return inTenant(request.organizationId, () =>
      work.reserve(
        request,
        (state, checkoutPending) =>
          decideSeatChange(state.record, {
            quantity,
            seatsInUse: 18,
            checkoutPending,
            decreaseEnabled: true,
          }),
        (_decision, state) => committedResponse('update-seats', state, 18),
      ),
    );
  }

  function observed(organizationId: string, quantity: number): ObservedSubscription {
    return {
      subscriptionId: `sub_${organizationId.replaceAll('-', '')}`,
      status: 'active',
      item: {
        priceId: 'price_team_year',
        interval: 'year',
        unitAmountMinorUnits: 6000,
        currency: 'EUR',
        quantity,
        periodStart,
        periodEnd: renewal,
      },
      cancelAtPeriodEnd: false,
      scheduleId: null,
      renewalPhaseQuantity: null,
    };
  }

  function commit(claim: MutationClaim, quantity: number) {
    const outcome = resolveMutationOutcome(
      claim.state.record,
      claim.mutation,
      observed(claim.organizationId, quantity),
    );
    if (outcome.kind !== 'present') throw new Error('The fixture outcome must be present.');
    return inTenant(claim.organizationId, () =>
      work.commit(claim, outcome, (state) => committedResponse('update-seats', state, 18)),
    );
  }

  async function expireLease(organizationId: string): Promise<void> {
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          `update subscription_records
           set reservation_lease_expires_at = clock_timestamp() - interval '1 second'
           where organization_id = $1`,
          [organizationId],
        );
      }),
    );
  }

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
      max: 6,
    });
    tenant = new TenantTransactionRunner<DatabaseSchema>(application);
    work = new DrizzleSubscriptionMutationUnitOfWork(
      tenant,
      new SystemTransactionRunner<DatabaseSchema>(application),
      legacy,
      5,
      new StripeEntitlementOutboxFence(
        { seatLimit: 5, storageByteLimit: 2_000_000_000 },
        new StripeEntitlementOutbox(validatingWriter),
      ),
      new SubscriptionRecordOutbox(validatingWriter),
    );
  });

  afterAll(async () => {
    try {
      await application?.end();
      await migrator?.end();
    } finally {
      if (started) compose('down', '--volumes', '--remove-orphans');
    }
  });

  it('lets only one of two concurrent changes from version 7 reserve the record', async () => {
    const organizationId = await atelierNord();
    const results = await Promise.all([
      reserve(seats(organizationId, 'seats-27', 27), 27),
      reserve(seats(organizationId, 'seats-30', 30), 30),
    ]);

    expect(results.map(({ status }) => status).sort()).toEqual(['change-in-progress', 'claimed']);
    await expect(reserve(seats(organizationId, 'seats-28', 28, 6), 28)).resolves.toEqual({
      status: 'version-mismatch',
      version: 7,
    });
  });

  it('commits the increase with the entitlement, both events and the replayed response', async () => {
    const organizationId = await atelierNord();
    const request = seats(organizationId, 'seats-27', 27);
    const reservation = await reserve(request, 27);
    if (reservation.status !== 'claimed') throw new Error('Expected a claim.');
    expect(reservation.claim.providerKey).toMatch(/^billing_[0-9a-f-]{36}$/u);
    await expect(inTenant(organizationId, () => work.resume(request))).resolves.toEqual({
      status: 'in-progress',
    });

    const response = await commit(reservation.claim, 27);
    expect(response).toEqual({
      kind: 'ok',
      status: 200,
      version: 8,
      body: { version: 8, seats: { used: 18, limit: 27, quantity: 27 }, scheduledSeatChange: null },
    });
    await expect(inTenant(organizationId, () => work.resume(request))).resolves.toEqual({
      status: 'replay',
      response,
    });
    await expect(
      inTenant(organizationId, () => work.resume({ ...request, body: '{"quantity":28}' })),
    ).resolves.toEqual({ status: 'key-reused' });

    const rows = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const events = await client.query(
          'select event_name, payload from outbox_events where organization_id = $1 order by event_name',
          [organizationId],
        );
        const snapshot = await client.query(
          'select seats, version from stripe_subscription_snapshots where organization_id = $1',
          [organizationId],
        );
        return { events: events.rows, snapshot: snapshot.rows[0] };
      }),
    );
    expect(rows.snapshot).toEqual({ seats: '27', version: '4' });
    expect(rows.events).toMatchObject([
      { event_name: 'subscription.changed.v1', payload: { seatLimit: 27, version: 4 } },
      {
        event_name: 'subscription.changed.v2',
        payload: {
          actor: { type: 'user', id: owner },
          version: 8,
          changes: ['seats-increased'],
          seatQuantity: 27,
          seatLimit: 27,
          entitlementVersion: 4,
        },
      },
    ]);
  });

  it('fences out a former holder once a recoverer claims the expired reservation', async () => {
    const organizationId = await atelierNord();
    const reservation = await reserve(seats(organizationId, 'seats-27', 27), 27);
    if (reservation.status !== 'claimed') throw new Error('Expected a claim.');
    await expect(
      inTenant(organizationId, () => work.recover(organizationId, reservation.claim.reservationId)),
    ).resolves.toBeNull();

    await expireLease(organizationId);
    const expired = await runWithOrganizationContext(context(null), () => work.findExpired(100));
    expect(expired).toContainEqual({
      organizationId,
      reservationId: reservation.claim.reservationId,
    });
    const recovered = await inTenant(organizationId, () =>
      work.recover(organizationId, reservation.claim.reservationId),
    );
    expect(recovered).toMatchObject({
      generation: reservation.claim.generation + 1,
      providerKey: reservation.claim.providerKey,
      mutation: reservation.claim.mutation,
    });
    if (recovered === null) throw new Error('Expected the recoverer to claim.');

    await expect(commit(reservation.claim, 27)).resolves.toBeNull();
    await expect(commit(recovered, 27)).resolves.toMatchObject({ version: 8 });
  });

  it('resumes the same key after its holder vanished, and fails it on resolution', async () => {
    const organizationId = await atelierNord();
    const request = seats(organizationId, 'seats-27', 27);
    const reservation = await reserve(request, 27);
    if (reservation.status !== 'claimed') throw new Error('Expected a claim.');
    await expireLease(organizationId);

    const resumed = await inTenant(organizationId, () => work.resume(request));
    expect(resumed).toMatchObject({
      status: 'claimed',
      claim: { generation: reservation.claim.generation + 1 },
    });
    if (resumed.status !== 'claimed') throw new Error('Expected a resumed claim.');
    const failure = { kind: 'problem', status: 503, code: 'billing.unavailable' } as const;
    await expect(
      inTenant(organizationId, () => work.resolve(resumed.claim, failure)),
    ).resolves.toBe(true);
    await expect(inTenant(organizationId, () => work.resume(request))).resolves.toEqual({
      status: 'replay',
      response: failure,
    });
    await expect(reserve(seats(organizationId, 'seats-26', 26), 26)).resolves.toMatchObject({
      status: 'claimed',
    });
  });

  it('commits the schedule Stripe released before a refused step, then fails the request', async () => {
    const organizationId = await atelierNord();
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          `update subscription_records set schedule_id = 'sub_sched_atelier',
             scheduled_seat_requested = 20, scheduled_seat_quantity = 20,
             scheduled_seat_effective_at = $2
           where organization_id = $1`,
          [organizationId, renewal],
        );
      }),
    );
    const request = seats(organizationId, 'seats-27', 27);
    const reservation = await reserve(request, 27);
    if (reservation.status !== 'claimed') throw new Error('Expected a claim.');
    const sync = syncSubscriptionRecord(
      reservation.claim.state.record,
      observed(organizationId, 25),
      'team',
    );
    if (sync === null) throw new Error('Expected the released schedule to change the record.');
    const failure = { kind: 'problem', status: 503, code: 'billing.unavailable' } as const;

    await expect(
      inTenant(organizationId, () => work.resolve(reservation.claim, failure, sync)),
    ).resolves.toBe(true);
    const state = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const record = await client.query(
          `select version, schedule_id, scheduled_seat_requested, reservation_id
           from subscription_records where organization_id = $1`,
          [organizationId],
        );
        const events = await client.query(
          `select payload from outbox_events
           where organization_id = $1 and event_name = 'subscription.changed.v2'`,
          [organizationId],
        );
        return { record: record.rows[0], events: events.rows };
      }),
    );
    expect(state.record).toEqual({
      version: '8',
      schedule_id: null,
      scheduled_seat_requested: null,
      reservation_id: null,
    });
    expect(state.events).toMatchObject([
      { payload: { version: 8, changes: ['seat-decrease-cancelled'], scheduledSeatChange: null } },
    ]);
    await expect(inTenant(organizationId, () => work.resume(request))).resolves.toEqual({
      status: 'replay',
      response: failure,
    });
  });

  it('raises the billed seats to the seats in use as a system change with its entitlement', async () => {
    const organizationId = await atelierNord();
    const reservation = await inTenant(organizationId, () =>
      work.reserveSystem(organizationId, (state) => decideSeatCoverage(state.record, 27)),
    );
    if (reservation.status !== 'claimed') throw new Error('Expected a system claim.');
    expect(reservation.claim).toMatchObject({
      operation: null,
      actorId: null,
      requestId: null,
      mutation: { kind: 'set-period-seats', quantity: 27, renewal: false },
    });
    expect(reservation.claim.providerKey).toMatch(/^billing_system_[0-9a-f-]{36}$/u);
    await expect(
      inTenant(organizationId, () =>
        work.reserveSystem(organizationId, (state) => decideSeatCoverage(state.record, 30)),
      ),
    ).resolves.toEqual({ status: 'change-in-progress' });

    await expect(commit(reservation.claim, 27)).resolves.toMatchObject({ version: 8 });
    const state = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const snapshot = await client.query(
          'select seats, version from stripe_subscription_snapshots where organization_id = $1',
          [organizationId],
        );
        const events = await client.query(
          `select payload from outbox_events
           where organization_id = $1 and event_name = 'subscription.changed.v2'`,
          [organizationId],
        );
        return { snapshot: snapshot.rows[0], events: events.rows };
      }),
    );
    expect(state.snapshot).toEqual({ seats: '27', version: '4' });
    expect(state.events).toMatchObject([
      {
        payload: {
          actor: { type: 'system', id: 'billing-service' },
          changes: ['seats-increased'],
          seatQuantity: 27,
          seatLimit: 27,
        },
      },
    ]);
  });

  it('keeps the renewal floor while past due, then drops it once the period is right', async () => {
    const organizationId = await atelierNord();
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          `update subscription_records set renewal_seat_floor = 20, status = 'past-due'
           where organization_id = $1`,
          [organizationId],
        );
      }),
    );
    const readFloor = () =>
      inTenant(organizationId, () =>
        tenant.run(async ({ client }) => {
          const result = await client.query(
            'select renewal_seat_floor from subscription_records where organization_id = $1',
            [organizationId],
          );
          return result.rows[0];
        }),
      );
    await expect(
      inTenant(organizationId, () =>
        work.reserveSystem(organizationId, (state) => decideSeatCoverage(state.record, 25)),
      ),
    ).resolves.toEqual({ status: 'unchanged' });
    await expect(readFloor()).resolves.toEqual({ renewal_seat_floor: '20' });
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          `update subscription_records set status = 'active' where organization_id = $1`,
          [organizationId],
        );
      }),
    );
    await expect(
      inTenant(organizationId, () =>
        work.reserveSystem(organizationId, (state) => decideSeatCoverage(state.record, 25)),
      ),
    ).resolves.toEqual({ status: 'unchanged' });
    const floor = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const result = await client.query(
          'select renewal_seat_floor, version from subscription_records where organization_id = $1',
          [organizationId],
        );
        return result.rows[0];
      }),
    );
    expect(floor).toEqual({ renewal_seat_floor: null, version: '7' });
  });

  it('does not lower an owner increase committed after the renewal floor', async () => {
    const organizationId = await atelierNord();
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          'update subscription_records set renewal_seat_floor = 18 where organization_id = $1',
          [organizationId],
        );
      }),
    );
    const reservation = await reserve(seats(organizationId, 'seats-27', 27), 27);
    if (reservation.status !== 'claimed') throw new Error('Expected a claim.');
    await expect(commit(reservation.claim, 27)).resolves.toMatchObject({ version: 8 });

    await expect(
      inTenant(organizationId, () =>
        work.reserveSystem(organizationId, (state) => decideSeatCoverage(state.record, 12)),
      ),
    ).resolves.toEqual({ status: 'unchanged' });
    const row = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const result = await client.query(
          'select seat_quantity, renewal_seat_floor from subscription_records where organization_id = $1',
          [organizationId],
        );
        return result.rows[0];
      }),
    );
    expect(row).toEqual({ seat_quantity: '27', renewal_seat_floor: null });
  });

  it('moves the entitlement and v1 when a resolution commits seats Stripe applied', async () => {
    const organizationId = await atelierNord();
    const reservation = await reserve(seats(organizationId, 'seats-27', 27), 27);
    if (reservation.status !== 'claimed') throw new Error('Expected a claim.');
    const sync = syncSubscriptionRecord(
      reservation.claim.state.record,
      observed(organizationId, 26),
      'team',
    );
    if (sync === null) throw new Error('Expected Stripe to show other seats.');
    const failure = { kind: 'problem', status: 503, code: 'billing.unavailable' } as const;

    await expect(
      inTenant(organizationId, () => work.resolve(reservation.claim, failure, sync)),
    ).resolves.toBe(true);
    const state = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const snapshot = await client.query(
          'select seats, version from stripe_subscription_snapshots where organization_id = $1',
          [organizationId],
        );
        const record = await client.query(
          'select seat_quantity, reservation_id from subscription_records where organization_id = $1',
          [organizationId],
        );
        const events = await client.query(
          `select event_name, payload from outbox_events where organization_id = $1
           order by event_name`,
          [organizationId],
        );
        return { snapshot: snapshot.rows[0], record: record.rows[0], events: events.rows };
      }),
    );
    expect(state.snapshot).toEqual({ seats: '26', version: '4' });
    expect(state.record).toEqual({ seat_quantity: '26', reservation_id: null });
    expect(state.events).toMatchObject([
      { event_name: 'subscription.changed.v1', payload: { seatLimit: 26, version: 4 } },
      {
        event_name: 'subscription.changed.v2',
        payload: { seatQuantity: 26, seatLimit: 26, entitlementVersion: 4 },
      },
    ]);
  });

  it('queues only adjustable renewal floors for seat coverage', async () => {
    const active = await atelierNord();
    const pastDue = await atelierNord();
    for (const [organizationId, status] of [
      [active, 'active'],
      [pastDue, 'past-due'],
    ] as const) {
      await inTenant(organizationId, () =>
        tenant.run(async ({ client }) => {
          await client.query(
            `update subscription_records set renewal_seat_floor = 18, status = $2
             where organization_id = $1`,
            [organizationId, status],
          );
        }),
      );
    }
    const candidates = new DrizzleSeatCoverageCandidates(
      new SystemTransactionRunner<DatabaseSchema>(application ?? fail()),
    );
    const queued = await runWithOrganizationContext(context(null), () =>
      candidates.renewals(null, 1_000),
    );

    expect(queued).toContain(active);
    expect(queued).not.toContain(pastDue);
  });

  it('migrates the former Free limits once, without a binding, at the next version', async () => {
    const migration = new DrizzleFreeEntitlementMigration(
      tenant,
      legacy,
      new StripeEntitlementOutbox(validatingWriter),
      new SubscriptionRecordOutbox(validatingWriter),
    );
    const former = { seats: 5, storageBytes: 2_000_000_000 };
    const allowance = { seats: 10, storageBytes: 5_000_000_000 };
    const neverPaid = randomUUID();
    const returned = await atelierNord();
    await inTenant(returned, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          `update stripe_subscription_snapshots set plan = 'free', seats = 5,
             storage_bytes = 2000000000, version = 4 where organization_id = $1`,
          [returned],
        );
        await client.query(
          `update subscription_records set plan = 'free', status = 'none', price_id = null,
             price_interval = null, price_unit_amount = null, price_currency = null,
             period_start = null, period_end = null, seat_quantity = null
           where organization_id = $1`,
          [returned],
        );
      }),
    );
    const team = await atelierNord();
    const migrate = (organizationId: string) =>
      inTenant(organizationId, () => migration.migrate(organizationId, former, allowance));

    await expect(migrate(neverPaid)).resolves.toBe('migrated');
    await expect(migrate(neverPaid)).resolves.toBe('unchanged');
    await expect(migrate(returned)).resolves.toBe('migrated');
    await expect(migrate(team)).resolves.toBe('unchanged');

    const read = (organizationId: string) =>
      inTenant(organizationId, () =>
        tenant.run(async ({ client }) => {
          const snapshot = await client.query(
            'select plan, seats, storage_bytes, version from stripe_subscription_snapshots where organization_id = $1',
            [organizationId],
          );
          const events = await client.query(
            'select event_name, payload from outbox_events where organization_id = $1 order by event_name',
            [organizationId],
          );
          return { snapshot: snapshot.rows[0], events: events.rows };
        }),
      );
    await expect(read(neverPaid)).resolves.toMatchObject({
      snapshot: { plan: 'free', seats: '10', storage_bytes: '5000000000', version: '1' },
      events: [
        {
          event_name: 'subscription.changed.v1',
          payload: { plan: 'free', seatLimit: 10, storageByteLimit: 5_000_000_000, version: 1 },
        },
      ],
    });
    await expect(read(returned)).resolves.toMatchObject({
      snapshot: { plan: 'free', seats: '10', version: '5' },
      events: [
        { event_name: 'subscription.changed.v1', payload: { version: 5, seatLimit: 10 } },
        {
          event_name: 'subscription.changed.v2',
          payload: {
            actor: { type: 'system', id: 'billing-service' },
            version: 8,
            changes: ['reconciled'],
            plan: 'free',
            entitlementVersion: 5,
          },
        },
      ],
    });
    await expect(read(team)).resolves.toMatchObject({ snapshot: { plan: 'team', version: '3' } });
  });

  it('keeps the ten seats a migrated Free organization brought to Team on a smaller increase', async () => {
    const organizationId = await atelierNord();
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          'update stripe_subscription_snapshots set seats = 10 where organization_id = $1',
          [organizationId],
        );
        await client.query(
          'update subscription_records set seat_quantity = 3 where organization_id = $1',
          [organizationId],
        );
      }),
    );
    const held = new DrizzleSubscriptionMutationUnitOfWork(
      tenant,
      new SystemTransactionRunner<DatabaseSchema>(application ?? fail()),
      legacy,
      5,
      new StripeEntitlementOutboxFence(
        { seatLimit: 5, storageByteLimit: 2_000_000_000 },
        new StripeEntitlementOutbox(validatingWriter),
      ),
      new SubscriptionRecordOutbox(validatingWriter),
      10,
    );
    const reservation = await inTenant(organizationId, () =>
      held.reserve(
        seats(organizationId, 'seats-4', 4),
        (state, checkoutPending) =>
          decideSeatChange(state.record, {
            quantity: 4,
            seatsInUse: 3,
            checkoutPending,
            decreaseEnabled: false,
          }),
        (_decision, state) => committedResponse('update-seats', state, 3),
      ),
    );
    if (reservation.status !== 'claimed') throw new Error('Expected a claim.');
    const outcome = resolveMutationOutcome(
      reservation.claim.state.record,
      reservation.claim.mutation,
      observed(organizationId, 4),
    );
    if (outcome.kind !== 'present') throw new Error('Expected the increase to be present.');
    await expect(
      inTenant(organizationId, () =>
        held.commit(reservation.claim, outcome, (state) =>
          committedResponse('update-seats', state, 3),
        ),
      ),
    ).resolves.toMatchObject({ body: { seats: { limit: 10, quantity: 4 } } });
  });

  it('creates the record of an earlier Team customer once, from the Stripe read', async () => {
    const organizationId = randomUUID();
    const suffix = organizationId.replaceAll('-', '');
    await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        await client.query(
          'insert into stripe_bindings (organization_id, customer_id, subscription_id) values ($1, $2, $3)',
          [organizationId, `cus_${suffix}`, `sub_${suffix}`],
        );
        await client.query(
          `insert into stripe_subscription_snapshots
             (organization_id, plan, seats, storage_bytes, version) values ($1, 'team', 25, 100000000000, 3)`,
          [organizationId],
        );
      }),
    );
    const system = new SystemTransactionRunner<DatabaseSchema>(application ?? fail());
    const backfill = new DrizzleSubscriptionRecordBackfill(
      tenant,
      system,
      legacy,
      new SubscriptionRecordOutbox(validatingWriter),
    );
    await expect(reserve(seats(organizationId, 'seats-27', 27, 0), 27)).resolves.toEqual({
      status: 'unavailable',
    });
    await expect(
      runWithOrganizationContext(context(null), () => backfill.findMissing(null, 1_000)),
    ).resolves.toContain(organizationId);

    const binding = {
      revision: 1,
      binding: { customerId: `cus_${suffix}`, subscriptionId: `sub_${suffix}` },
    };
    const insert = () =>
      inTenant(organizationId, () =>
        backfill.insertMissing(organizationId, binding, observed(organizationId, 25)),
      );
    await expect(Promise.all([insert(), insert()])).resolves.toEqual([true, true]);

    await expect(
      runWithOrganizationContext(context(null), () => backfill.findMissing(null, 1_000)),
    ).resolves.not.toContain(organizationId);
    const events = await inTenant(organizationId, () =>
      tenant.run(async ({ client }) => {
        const result = await client.query(
          `select payload from outbox_events
           where organization_id = $1 and event_name = 'subscription.changed.v2'`,
          [organizationId],
        );
        return result.rows;
      }),
    );
    expect(events).toMatchObject([
      {
        payload: {
          actor: { type: 'system', id: 'billing-service' },
          version: 1,
          changes: ['reconciled'],
          seatQuantity: 25,
          entitlementVersion: 3,
        },
      },
    ]);
    await expect(reserve(seats(organizationId, 'seats-27', 27, 1), 27)).resolves.toMatchObject({
      status: 'claimed',
    });
  });
});

function fail(): never {
  throw new Error('The application pool is not open.');
}

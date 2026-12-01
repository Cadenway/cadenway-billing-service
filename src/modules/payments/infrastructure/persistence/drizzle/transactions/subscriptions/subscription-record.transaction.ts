import type { DatabaseSchema, TransactionScope } from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { BillingEntitlement } from '../../../../../application/models/subscriptions/billing-entitlement.model.js';
import type { CommittedSubscription } from '../../../../../application/models/subscriptions/committed-subscription.model.js';
import type { SubscriptionRecord } from '../../../../../domain/value-objects/subscriptions/subscription-record.value-object.js';
import {
  recordParameters,
  subscriptionRecordRow,
  toSubscriptionRecord,
} from '../../mappers/subscriptions/subscription-record-row.mapper.js';

const entitlementRow = z.object({
  plan: z.enum(['free', 'team']),
  seats: z.coerce.number().int().positive(),
  storage_bytes: z.coerce.number().int().positive(),
  version: z.coerce.number().int().positive(),
});

const reservationRow = z.object({
  reservation_id: z.uuid().nullable(),
  reservation_operation: z.string().nullable(),
  reservation_actor_id: z.uuid().nullable(),
  reservation_request_id: z.uuid().nullable(),
  reservation_target: z.unknown(),
  reservation_provider_key: z.string().nullable(),
  reservation_lease_expires_at: z.date().nullable(),
  reservation_created_at: z.date().nullable(),
  reservation_generation: z.coerce.number().int().nonnegative(),
  leased: z.boolean().nullable(),
});

/** The committed state of a tenant with its reservation columns, read under the record lock. */
export interface LockedSubscription {
  // #region Properties
  /** Record and entitlement; version zero without a record row. */
  readonly state: CommittedSubscription;

  /** Whether a record row exists. */
  readonly exists: boolean;

  /** Reservation columns of the row, `null` without a row. */
  readonly reservation: z.output<typeof reservationRow> | null;

  /** Whether a submitted Checkout is still unresolved. */
  readonly checkoutPending: boolean;
  // #endregion
}

/** The record of an organization that never had a paid subscription. */
export function emptyRecord(): SubscriptionRecord {
  return {
    version: 0,
    plan: 'free',
    status: 'none',
    subscriptionId: null,
    price: null,
    billingPeriod: null,
    seatQuantity: null,
    scheduleId: null,
    scheduledSeatChange: null,
    scheduledPlanChange: null,
  };
}

/**
 * Locks and reads the subscription record row of the tenant, its bound subscription and the
 * committed entitlement (the legacy Free baseline without a snapshot). Unless `missingTeam` is
 * `accept`, returns `null` for a committed Team entitlement without a record, which the next
 * reconciliation of a Stripe event creates.
 */
export async function lockSubscription(
  scope: TransactionScope<DatabaseSchema>,
  organizationId: string,
  legacy: BillingEntitlement,
  options: { readonly lock?: boolean; readonly missingTeam?: 'refuse' | 'accept' } = {},
): Promise<LockedSubscription | null> {
  const lock = options.lock ?? true;
  const records = await scope.client.query(
    `select r.*, b.subscription_id,
       r.reservation_lease_expires_at > clock_timestamp() as leased
     from subscription_records r
     left join stripe_bindings b on b.organization_id = r.organization_id
     where r.organization_id = $1
     limit 1 ${lock ? 'for update of r' : ''}`,
    [organizationId],
  );
  const snapshots = await scope.client.query(
    `select plan, seats, storage_bytes, version from stripe_subscription_snapshots
     where organization_id = $1 limit 1`,
    [organizationId],
  );
  const pending = await scope.client.query(
    `select 1 from stripe_checkout_attempts
     where organization_id = $1 and provider_started_at is not null and resolved_at is null
     limit 1`,
    [organizationId],
  );
  const snapshot = snapshots.rows[0] === undefined ? null : entitlementRow.parse(snapshots.rows[0]);
  const entitlement: BillingEntitlement =
    snapshot === null
      ? legacy
      : {
          plan: snapshot.plan,
          seatLimit: snapshot.seats,
          storageByteLimit: snapshot.storage_bytes,
          version: snapshot.version,
        };
  const raw: unknown = records.rows[0];
  if (raw === undefined) {
    if (entitlement.plan === 'team' && options.missingTeam !== 'accept') return null;
    return {
      state: { record: emptyRecord(), entitlement },
      exists: false,
      reservation: null,
      checkoutPending: pending.rows.length !== 0,
    };
  }
  return {
    state: { record: toSubscriptionRecord(subscriptionRecordRow.parse(raw)), entitlement },
    exists: true,
    reservation: reservationRow.parse(raw),
    checkoutPending: pending.rows.length !== 0,
  };
}

/** Inserts or replaces the record columns and resolves any reservation; generation is kept. */
export async function writeSubscriptionRecord(
  scope: TransactionScope<DatabaseSchema>,
  organizationId: string,
  record: SubscriptionRecord,
): Promise<void> {
  await scope.client.query(
    `insert into subscription_records (organization_id, version, plan, status, price_id,
       price_interval, price_unit_amount, price_currency, period_start, period_end, seat_quantity,
       schedule_id, scheduled_seat_requested, scheduled_seat_quantity, scheduled_seat_effective_at,
       scheduled_plan, scheduled_plan_effective_at, renewal_seat_floor)
     values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
     on conflict (organization_id) do update set version = excluded.version, plan = excluded.plan,
       status = excluded.status, price_id = excluded.price_id,
       price_interval = excluded.price_interval, price_unit_amount = excluded.price_unit_amount,
       price_currency = excluded.price_currency, period_start = excluded.period_start,
       period_end = excluded.period_end, seat_quantity = excluded.seat_quantity,
       schedule_id = excluded.schedule_id,
       scheduled_seat_requested = excluded.scheduled_seat_requested,
       scheduled_seat_quantity = excluded.scheduled_seat_quantity,
       scheduled_seat_effective_at = excluded.scheduled_seat_effective_at,
       scheduled_plan = excluded.scheduled_plan,
       scheduled_plan_effective_at = excluded.scheduled_plan_effective_at,
       renewal_seat_floor = excluded.renewal_seat_floor,
       reservation_id = null, reservation_operation = null, reservation_actor_id = null,
       reservation_request_id = null, reservation_target = null, reservation_provider_key = null,
       reservation_lease_expires_at = null, reservation_created_at = null,
       updated_at = clock_timestamp()`,
    [organizationId, ...recordParameters(record)],
  );
}

/** Replaces the committed entitlement snapshot at its next version. */
export async function writeEntitlementSnapshot(
  scope: TransactionScope<DatabaseSchema>,
  organizationId: string,
  entitlement: BillingEntitlement,
  scheduledCancellation: boolean,
): Promise<void> {
  await scope.client.query(
    `insert into stripe_subscription_snapshots
       (organization_id, plan, seats, storage_bytes, scheduled_cancellation, version)
     values ($1, $2, $3, $4, $5, $6)
     on conflict (organization_id) do update
       set plan = excluded.plan, seats = excluded.seats, storage_bytes = excluded.storage_bytes,
           scheduled_cancellation = excluded.scheduled_cancellation, version = excluded.version,
           updated_at = now()`,
    [
      organizationId,
      entitlement.plan,
      entitlement.seatLimit,
      entitlement.storageByteLimit,
      scheduledCancellation,
      entitlement.version,
    ],
  );
}

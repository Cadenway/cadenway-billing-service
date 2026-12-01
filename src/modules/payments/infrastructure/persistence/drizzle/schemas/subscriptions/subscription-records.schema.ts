import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  jsonb,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const maximum = sql.raw('9007199254740991');
const tenant = sql`organization_id = nullif(current_setting('app.organization_id', true), '')::uuid`;

/**
 * The versioned subscription record of an organization (`BillingSubscriptionDetails.version`) and
 * its single subscription mutation reservation. A row exists from the first paid subscription;
 * an organization without one has version zero.
 */
export const subscriptionRecords = pgTable(
  'subscription_records',
  {
    organizationId: uuid('organization_id').primaryKey(),
    version: bigint('version', { mode: 'number' }).notNull(),
    plan: text('plan').$type<'free' | 'team'>().notNull(),
    status: text('status').notNull(),
    priceId: text('price_id'),
    priceInterval: text('price_interval'),
    priceUnitAmount: bigint('price_unit_amount', { mode: 'number' }),
    priceCurrency: text('price_currency'),
    periodStart: timestamp('period_start', { withTimezone: true }),
    periodEnd: timestamp('period_end', { withTimezone: true }),
    seatQuantity: bigint('seat_quantity', { mode: 'number' }),
    scheduleId: text('schedule_id'),
    scheduledSeatRequested: bigint('scheduled_seat_requested', { mode: 'number' }),
    scheduledSeatQuantity: bigint('scheduled_seat_quantity', { mode: 'number' }),
    scheduledSeatEffectiveAt: timestamp('scheduled_seat_effective_at', { withTimezone: true }),
    scheduledPlan: text('scheduled_plan'),
    scheduledPlanEffectiveAt: timestamp('scheduled_plan_effective_at', { withTimezone: true }),
    renewalSeatFloor: bigint('renewal_seat_floor', { mode: 'number' }),
    reservationId: uuid('reservation_id'),
    reservationOperation: text('reservation_operation'),
    reservationActorId: uuid('reservation_actor_id'),
    reservationRequestId: uuid('reservation_request_id'),
    reservationTarget: jsonb('reservation_target'),
    reservationProviderKey: text('reservation_provider_key'),
    reservationLeaseExpiresAt: timestamp('reservation_lease_expires_at', { withTimezone: true }),
    reservationCreatedAt: timestamp('reservation_created_at', { withTimezone: true }),
    reservationGeneration: bigint('reservation_generation', { mode: 'number' })
      .notNull()
      .default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('subscription_records_version_check', sql`${table.version} between 1 and ${maximum}`),
    check('subscription_records_plan_check', sql`${table.plan} in ('free', 'team')`),
    check(
      'subscription_records_status_check',
      sql`${table.status} in ('none', 'active', 'trialing', 'past-due', 'unpaid', 'paused', 'incomplete')`,
    ),
    check(
      'subscription_records_seat_quantity_check',
      sql`${table.seatQuantity} is null or ${table.seatQuantity} between 1 and ${maximum}`,
    ),
    check(
      'subscription_records_scheduled_seat_check',
      sql`(${table.scheduledSeatRequested} is null and ${table.scheduledSeatQuantity} is null
          and ${table.scheduledSeatEffectiveAt} is null)
        or (${table.scheduledSeatRequested} between 1 and 10000
          and ${table.scheduledSeatQuantity} >= ${table.scheduledSeatRequested}
          and ${table.scheduledSeatEffectiveAt} is not null)`,
    ),
    check(
      'subscription_records_scheduled_plan_check',
      sql`(${table.scheduledPlan} is null and ${table.scheduledPlanEffectiveAt} is null)
        or (${table.scheduledPlan} = 'free' and ${table.scheduledPlanEffectiveAt} is not null)`,
    ),
    check(
      'subscription_records_reservation_check',
      sql`(${table.reservationId} is null and ${table.reservationOperation} is null
          and ${table.reservationProviderKey} is null and ${table.reservationLeaseExpiresAt} is null
          and ${table.reservationCreatedAt} is null and ${table.reservationTarget} is null)
        or (${table.reservationId} is not null and ${table.reservationOperation} is not null
          and ${table.reservationProviderKey} ~ '^[!-~]{1,255}$'
          and ${table.reservationLeaseExpiresAt} is not null
          and ${table.reservationCreatedAt} is not null and ${table.reservationTarget} is not null)`,
    ),
    check(
      'subscription_records_renewal_seat_floor_check',
      sql`${table.renewalSeatFloor} is null or ${table.renewalSeatFloor} between 1 and 10000`,
    ),
    check(
      'subscription_records_generation_check',
      sql`${table.reservationGeneration} between 0 and ${maximum}`,
    ),
    index('subscription_records_reserved')
      .on(table.reservationLeaseExpiresAt)
      .where(sql`${table.reservationId} is not null`),
    pgPolicy('subscription_records_tenant_isolation', {
      using: sql`${tenant} or current_setting('app.system_access', true) = 'on'`,
      withCheck: sql`${tenant} or current_setting('app.system_access', true) = 'on'`,
    }),
  ],
).enableRLS();

/**
 * Billing idempotency records of owner requests: the response replay for 24 hours and the scope
 * the Stripe idempotency key of a subscription mutation is derived from.
 */
export const subscriptionRequests = pgTable(
  'subscription_requests',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    operation: text('operation').notNull(),
    keyDigest: text('key_digest').notNull(),
    bodyDigest: text('body_digest').notNull(),
    status: text('status').$type<'pending' | 'completed' | 'failed'>().notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    completedAt: timestamp('completed_at', { withTimezone: true }),
  },
  (table) => [
    uniqueIndex('subscription_requests_key_unique').on(
      table.organizationId,
      table.actorId,
      table.operation,
      table.keyDigest,
    ),
    check(
      'subscription_requests_operation_check',
      sql`${table.operation} in ('update-seats', 'cancel-seat-change', 'schedule-plan-change',
        'cancel-plan-change', 'sales-request')`,
    ),
    check(
      'subscription_requests_digest_check',
      sql`${table.keyDigest} ~ '^[a-f0-9]{64}$' and ${table.bodyDigest} ~ '^[a-f0-9]{64}$'`,
    ),
    check(
      'subscription_requests_status_check',
      sql`(${table.status} = 'pending' and ${table.responseStatus} is null
          and ${table.completedAt} is null)
        or (${table.status} in ('completed', 'failed') and ${table.responseStatus} between 200 and 599
          and ${table.completedAt} is not null)`,
    ),
    pgPolicy('subscription_requests_tenant_isolation', {
      using: sql`${tenant} or current_setting('app.system_access', true) = 'on'`,
      withCheck: sql`${tenant} or current_setting('app.system_access', true) = 'on'`,
    }),
  ],
).enableRLS();

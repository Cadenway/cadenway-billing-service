import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  index,
  integer,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const maxSafeInteger = sql.raw('9007199254740991');

/**
 * Monthly counters of API calls and automation runs per organization, UTC calendar month and
 * metering generation. `period_start` is midnight UTC on the first day of the counted month;
 * `generation_start` is the start of the measurement the units were counted in. Rows are never
 * deleted when a new generation starts.
 */
export const usagePeriodCounters = pgTable(
  'usage_period_counters',
  {
    organizationId: uuid('organization_id').notNull(),
    metric: text('metric').notNull(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    generationStart: timestamp('generation_start', { withTimezone: true }).notNull(),
    used: bigint('used', { mode: 'number' }).notNull(),
    version: bigint('version', { mode: 'number' }).notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.organizationId, table.periodStart, table.metric, table.generationStart],
    }),
    check(
      'usage_period_counters_metric_check',
      sql`${table.metric} in ('api-calls', 'automation-runs')`,
    ),
    check(
      'usage_period_counters_period_start_check',
      sql`${table.periodStart} = date_trunc('month', ${table.periodStart}, 'UTC')`,
    ),
    check(
      'usage_period_counters_generation_check',
      sql`${table.generationStart} < ${table.periodStart} + interval '1 month'`,
    ),
    check('usage_period_counters_used_check', sql`${table.used} between 0 and ${maxSafeInteger}`),
    check(
      'usage_period_counters_version_check',
      sql`${table.version} between 1 and ${maxSafeInteger}`,
    ),
    pgPolicy('usage_period_counters_tenant_isolation', {
      using: sql`organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on'`,
      withCheck: sql`organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on'`,
    }),
  ],
).enableRLS();

/**
 * The threshold crossings of each organization, monthly metric, UTC month and `limited` allowance
 * (`quota.threshold-reached.v2`). Each crossing is its own row with a quota version unique per
 * organization and metric, and the generation of the counter that crossed. A row is pending until
 * the confirmation worker publishes it (`confirmed_at` set) and then stays, so a counter restarting
 * in a new generation does not cross the same month again at the same allowance. A failed
 * confirmation counts an attempt and postpones the next one (`next_attempt_at`).
 */
export const usageMonthlyThresholds = pgTable(
  'usage_monthly_thresholds',
  {
    organizationId: uuid('organization_id').notNull(),
    metric: text('metric').notNull(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    quotaLimit: bigint('quota_limit', { mode: 'number' }).notNull(),
    generationStart: timestamp('generation_start', { withTimezone: true }).notNull(),
    eventVersion: bigint('event_version', { mode: 'number' }).notNull(),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      columns: [table.organizationId, table.metric, table.periodStart, table.quotaLimit],
    }),
    uniqueIndex('usage_monthly_thresholds_event_version_unique').on(
      table.organizationId,
      table.metric,
      table.eventVersion,
    ),
    index('usage_monthly_thresholds_pending')
      .on(table.nextAttemptAt)
      .where(sql`${table.confirmedAt} is null`),
    check('usage_monthly_thresholds_attempts_check', sql`${table.attempts} >= 0`),
    check(
      'usage_monthly_thresholds_metric_check',
      sql`${table.metric} in ('api-calls', 'automation-runs')`,
    ),
    check(
      'usage_monthly_thresholds_period_start_check',
      sql`${table.periodStart} = date_trunc('month', ${table.periodStart}, 'UTC')`,
    ),
    check(
      'usage_monthly_thresholds_generation_check',
      sql`${table.generationStart} < ${table.periodStart} + interval '1 month'`,
    ),
    check(
      'usage_monthly_thresholds_quota_limit_check',
      sql`${table.quotaLimit} between 1 and ${maxSafeInteger}`,
    ),
    check(
      'usage_monthly_thresholds_event_version_check',
      sql`${table.eventVersion} between 1 and ${maxSafeInteger}`,
    ),
    pgPolicy('usage_monthly_thresholds_tenant_isolation', {
      using: sql`organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on'`,
      withCheck: sql`organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on'`,
    }),
  ],
).enableRLS();

/**
 * The current metering generation of each monthly metric: the broker creation time of the durable
 * consumer that delivers it, kept as received (`consumer_created_at`) and as an instant truncated to
 * the millisecond (`started_at`). It only moves forward, to a later durable. It holds no organization data, like the kit's `processed_events`, so it has
 * no row-level security.
 */
export const usageMeteringStarts = pgTable(
  'usage_metering_starts',
  {
    metric: text('metric').primaryKey(),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    consumerCreatedAt: text('consumer_created_at'),
  },
  (table) => [
    check(
      'usage_metering_starts_metric_check',
      sql`${table.metric} in ('api-calls', 'automation-runs')`,
    ),
    check(
      'usage_metering_starts_consumer_created_at_check',
      sql`${table.consumerCreatedAt} is null or length(${table.consumerCreatedAt}) between 1 and 64`,
    ),
  ],
);

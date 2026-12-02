import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const maxSafeInteger = sql.raw('9007199254740991');

/**
 * Monthly counters of API calls and automation runs per organization and UTC calendar month.
 * `period_start` is midnight UTC on the first day of the counted month.
 */
export const usagePeriodCounters = pgTable(
  'usage_period_counters',
  {
    organizationId: uuid('organization_id').notNull(),
    metric: text('metric').notNull(),
    periodStart: timestamp('period_start', { withTimezone: true }).notNull(),
    used: bigint('used', { mode: 'number' }).notNull(),
    version: bigint('version', { mode: 'number' }).notNull().default(1),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ columns: [table.organizationId, table.periodStart, table.metric] }),
    check(
      'usage_period_counters_metric_check',
      sql`${table.metric} in ('api-calls', 'automation-runs')`,
    ),
    check(
      'usage_period_counters_period_start_check',
      sql`${table.periodStart} = date_trunc('month', ${table.periodStart}, 'UTC')`,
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
 * The start of each monthly metric's measurement: the broker creation time of the durable consumer
 * that delivers it, kept as received (`consumer_created_at`) and as an instant (`started_at`). A
 * recreated durable restarts both. It holds no organization data, like the kit's `processed_events`, so it has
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

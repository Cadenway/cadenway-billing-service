import { sql } from 'drizzle-orm';
import {
  check,
  index,
  integer,
  pgPolicy,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

const tenant = sql`organization_id = nullif(current_setting('app.organization_id', true), '')::uuid`;

/**
 * One row per organization deleted for good (`organization.deleted.v1` or
 * `listDeletedOrganizationsInternal`), never removed: every later event or Stripe delivery of the
 * organization is dropped while it exists. It also tracks the erasure of Billing's own rows and
 * keeps the Stripe customer of the organization, so that a Stripe delivery for it after the
 * erasure is still recognised and acknowledged.
 */
export const organizationTombstones = pgTable(
  'organization_tombstones',
  {
    organizationId: uuid('organization_id').primaryKey(),
    deletedAt: timestamp('deleted_at', { withTimezone: true }).notNull(),
    source: text('source').$type<'event' | 'recovery'>().notNull(),
    eventId: uuid('event_id'),
    erasureKey: uuid('erasure_key').notNull(),
    stripeCustomerId: text('stripe_customer_id'),
    erasureAttempts: integer('erasure_attempts').notNull().default(0),
    nextErasureAt: timestamp('next_erasure_at', { withTimezone: true }).notNull().defaultNow(),
    erasedAt: timestamp('erased_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('organization_tombstones_pending_erasure')
      .on(table.nextErasureAt, table.organizationId)
      .where(sql`${table.erasedAt} is null`),
    uniqueIndex('organization_tombstones_stripe_customer')
      .on(table.stripeCustomerId)
      .where(sql`${table.stripeCustomerId} is not null`),
    check('organization_tombstones_source_check', sql`${table.source} in ('event', 'recovery')`),
    check(
      'organization_tombstones_event_check',
      sql`(${table.source} = 'event') = (${table.eventId} is not null)`,
    ),
    check(
      'organization_tombstones_stripe_customer_check',
      sql`${table.stripeCustomerId} is null or ${table.stripeCustomerId} ~ '^cus_[A-Za-z0-9_]{1,250}$'`,
    ),
    check(
      'organization_tombstones_attempts_check',
      sql`${table.erasureAttempts} between 0 and 1000000`,
    ),
    pgPolicy('organization_tombstones_tenant_isolation', { using: tenant, withCheck: tenant }),
    pgPolicy('organization_tombstones_system_select', {
      for: 'select',
      using: sql`current_setting('app.system_access', true) = 'on'`,
    }),
  ],
).enableRLS();

/**
 * Where the recovery of missed deletions stands in organization-service's export: the cursor of
 * the last page read, kept until a later page exists. It holds no organization data.
 */
export const organizationDeletionRecovery = pgTable(
  'organization_deletion_recovery',
  {
    source: text('source').primaryKey(),
    cursor: text('cursor'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check(
      'organization_deletion_recovery_source_check',
      sql`${table.source} = 'organization-service'`,
    ),
    check(
      'organization_deletion_recovery_cursor_check',
      sql`${table.cursor} is null or length(${table.cursor}) between 1 and 1024`,
    ),
  ],
);

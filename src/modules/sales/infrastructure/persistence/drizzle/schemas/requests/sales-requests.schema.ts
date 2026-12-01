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
 * Enterprise sales requests of organizations. The message and both addresses stay until 30 days
 * after the relay published the `sales-request.submitted.v1` event, then they are erased; the row
 * stays for the 7-day rule and the organization's history.
 */
export const salesRequests = pgTable(
  'sales_requests',
  {
    id: uuid('id').primaryKey(),
    organizationId: uuid('organization_id').notNull(),
    requesterId: uuid('requester_id').notNull(),
    plan: text('plan').notNull(),
    teamSize: integer('team_size'),
    message: text('message'),
    contactEmail: text('contact_email'),
    requesterEmail: text('requester_email'),
    currentPlan: text('current_plan').notNull(),
    seatQuantity: bigint('seat_quantity', { mode: 'number' }),
    seatsInUse: bigint('seats_in_use', { mode: 'number' }).notNull(),
    eventId: uuid('event_id').notNull(),
    submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    erasedAt: timestamp('erased_at', { withTimezone: true }),
  },
  (table) => [
    index('sales_requests_recent').on(table.organizationId, table.submittedAt),
    index('sales_requests_unpublished')
      .on(table.submittedAt)
      .where(sql`${table.publishedAt} is null`),
    index('sales_requests_erasable')
      .on(table.publishedAt)
      .where(sql`${table.erasedAt} is null`),
    check('sales_requests_plan_check', sql`${table.plan} = 'enterprise'`),
    check('sales_requests_current_plan_check', sql`${table.currentPlan} in ('free', 'team')`),
    check(
      'sales_requests_team_size_check',
      sql`${table.teamSize} is null or ${table.teamSize} between 1 and 1000000`,
    ),
    check(
      'sales_requests_message_check',
      sql`${table.message} is null or length(${table.message}) between 1 and 2000`,
    ),
    check(
      'sales_requests_email_check',
      sql`(${table.contactEmail} is null or length(${table.contactEmail}) <= 254)
        and (${table.requesterEmail} is null or length(${table.requesterEmail}) <= 254)`,
    ),
    check(
      'sales_requests_seats_check',
      sql`(${table.seatQuantity} is null or ${table.seatQuantity} between 1 and ${maximum})
        and ${table.seatsInUse} between 0 and ${maximum}`,
    ),
    check(
      'sales_requests_erased_check',
      sql`${table.erasedAt} is null or (${table.publishedAt} is not null and ${table.message} is null
        and ${table.contactEmail} is null and ${table.requesterEmail} is null)`,
    ),
    pgPolicy('sales_requests_tenant_isolation', {
      using: sql`${tenant} or current_setting('app.system_access', true) = 'on'`,
      withCheck: sql`${tenant} or current_setting('app.system_access', true) = 'on'`,
    }),
  ],
).enableRLS();

/** Idempotency records of sales requests: the response replayed for 24 hours. */
export const salesRequestKeys = pgTable(
  'sales_request_keys',
  {
    organizationId: uuid('organization_id').notNull(),
    actorId: uuid('actor_id').notNull(),
    keyDigest: text('key_digest').notNull(),
    bodyDigest: text('body_digest').notNull(),
    status: text('status').$type<'pending' | 'completed'>().notNull(),
    responseStatus: integer('response_status'),
    responseBody: jsonb('response_body'),
    leaseExpiresAt: timestamp('lease_expires_at', { withTimezone: true }),
    leaseToken: uuid('lease_token'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('sales_request_keys_unique').on(
      table.organizationId,
      table.actorId,
      table.keyDigest,
    ),
    check(
      'sales_request_keys_digest_check',
      sql`${table.keyDigest} ~ '^[a-f0-9]{64}$' and ${table.bodyDigest} ~ '^[a-f0-9]{64}$'`,
    ),
    check(
      'sales_request_keys_status_check',
      sql`(${table.status} = 'pending' and ${table.leaseExpiresAt} is not null)
        or (${table.status} = 'completed' and ${table.responseStatus} between 200 and 599)`,
    ),
    pgPolicy('sales_request_keys_tenant_isolation', {
      using: tenant,
      withCheck: tenant,
    }),
  ],
).enableRLS();

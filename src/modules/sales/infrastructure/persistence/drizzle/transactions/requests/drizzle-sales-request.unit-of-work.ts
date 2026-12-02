import { createHash } from 'node:crypto';

import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type TenantTransactionRunner,
  type TransactionScope,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { SalesRequestKey } from '../../../../../application/models/requests/sales-request-key.model.js';
import type { SalesRequestReceipt } from '../../../../../application/models/requests/sales-request-receipt.model.js';
import type { SalesRequestResult } from '../../../../../application/models/requests/sales-request-result.model.js';
import type { DeletedOrganizationReader } from '../../../../../application/ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { SalesRequestUnitOfWork } from '../../../../../application/ports/outbound/transactions/requests/sales-request-unit-of-work.port.js';
import { salesRequestWindowDays } from '../../../../../domain/policies/requests/sales-request-window.policy.js';
import type { SalesRequestOutbox } from '../../../../messaging/outbox/requests/sales-request-outbox.adapter.js';

const keyRow = z.object({
  body_digest: z.string(),
  status: z.enum(['pending', 'completed']),
  response_body: z.unknown(),
  live: z.boolean(),
  leased: z.boolean().nullable(),
});

const storedResult: z.ZodType<SalesRequestResult> = z.union([
  z.object({
    status: z.literal('accepted'),
    receipt: z.object({ id: z.uuid(), submittedAt: z.string() }),
  }),
  z.object({ status: z.literal('contact-email-required') }),
]);

const recentRow = z.object({ id: z.uuid(), submitted_at: z.date() });

/** Hex SHA-256 of a UTF-8 string. */
function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/** Serializes the sales requests of an organization with its idempotency records. */
export class DrizzleSalesRequestUnitOfWork implements SalesRequestUnitOfWork {
  // #region Constructor
  /**
   * Binds the tenant runner, the restricted outbox and the tombstones. Every writing transaction
   * checks the tombstone first, under the organization's shared deletion lock, and writes nothing
   * for a deleted organization.
   */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly outbox: Pick<SalesRequestOutbox, 'append'>,
    private readonly tombstones?: DeletedOrganizationReader,
  ) {}
  // #endregion

  // #region Methods
  /** Answers from the key or the request of the last 7 days, or holds the key for two minutes. */
  public begin(key: SalesRequestKey): ReturnType<SalesRequestUnitOfWork['begin']> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      this.assertTenant(scope, key.organizationId);
      await this.refuseDeleted(key.organizationId);
      await this.lock(scope, key.organizationId);
      const found = await scope.client.query(
        `select body_digest, status, response_body,
           created_at > clock_timestamp() - interval '24 hours' as live,
           lease_expires_at > clock_timestamp() as leased
         from sales_request_keys
         where organization_id = $1 and actor_id = $2 and key_digest = $3 limit 1 for update`,
        [key.organizationId, key.actorId, digest(key.idempotencyKey)],
      );
      const existing = found.rows[0] === undefined ? null : keyRow.parse(found.rows[0]);
      if (existing?.live === true || existing?.leased === true) {
        if (existing.body_digest !== digest(key.body)) return { status: 'key-reused' };
        if (existing.status === 'pending') {
          if (existing.leased === true) return { status: 'in-progress' };
        } else {
          const result = storedResult.safeParse(existing.response_body);
          if (result.success) return { status: 'replay', result: result.data };
        }
      }
      await scope.client.query(
        `delete from sales_request_keys
         where organization_id = $1 and actor_id = $2 and key_digest = $3`,
        [key.organizationId, key.actorId, digest(key.idempotencyKey)],
      );
      const recent = await this.recent(scope, key.organizationId);
      if (recent !== null) {
        const result: SalesRequestResult = { status: 'accepted', receipt: recent };
        await this.insertKey(scope, key, 'completed', result);
        return { status: 'replay', result };
      }
      const lease = await this.insertKey(scope, key, 'pending', null);
      if (lease === null) throw new Error('A pending sales request key has no lease.');
      return { status: 'open', lease };
    });
  }

  /** Records the request and its event, or answers a request another key recorded meanwhile. */
  public record(
    key: SalesRequestKey,
    lease: string,
    record: Parameters<SalesRequestUnitOfWork['record']>[2],
  ): Promise<SalesRequestReceipt> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      this.assertTenant(scope, key.organizationId);
      await this.refuseDeleted(key.organizationId);
      await this.lock(scope, key.organizationId);
      await this.holdLease(scope, key, lease);
      let receipt = await this.recent(scope, key.organizationId);
      if (receipt === null) {
        const generated = await scope.client.query('select uuidv7() as id');
        const id = z.object({ id: z.uuid() }).parse(generated.rows[0]).id;
        const event = await this.outbox.append(scope, key.organizationId, key.actorId, id, record);
        await scope.client.query(
          `insert into sales_requests (id, organization_id, requester_id, plan, team_size, message,
             contact_email, requester_email, current_plan, seat_quantity, seats_in_use, event_id,
             submitted_at)
           values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
          [
            id,
            key.organizationId,
            key.actorId,
            record.plan,
            record.teamSize,
            record.message,
            record.contactEmail,
            record.requesterEmail,
            record.currentPlan,
            record.seatQuantity,
            record.seatsInUse,
            event.id,
            event.occurredAt,
          ],
        );
        receipt = { id, submittedAt: new Date(event.occurredAt).toISOString() };
      }
      await this.completeKey(scope, key, { status: 'accepted', receipt });
      return receipt;
    });
  }

  /** Stores a final refusal for the key while the lease still holds it. */
  public async refuse(
    key: SalesRequestKey,
    lease: string,
    result: SalesRequestResult,
  ): Promise<void> {
    assertNoActiveTransaction();
    await this.tenant.run(async (scope) => {
      this.assertTenant(scope, key.organizationId);
      await this.refuseDeleted(key.organizationId);
      await this.holdLease(scope, key, lease);
      await this.completeKey(scope, key, result);
    });
  }

  /** Refuses a deleted organization, which answers `503 billing.unavailable`. */
  private async refuseDeleted(organizationId: string): Promise<void> {
    if ((await this.tombstones?.isDeleted(organizationId)) === true) {
      throw new Error('The organization is deleted.');
    }
  }

  /** Deletes the key this lease holds, so that a retry with it starts again. */
  public async release(key: SalesRequestKey, lease: string): Promise<void> {
    assertNoActiveTransaction();
    await this.tenant.run(async (scope) => {
      this.assertTenant(scope, key.organizationId);
      await scope.client.query(
        `delete from sales_request_keys
         where organization_id = $1 and actor_id = $2 and key_digest = $3 and status = 'pending'
           and lease_token = $4`,
        [key.organizationId, key.actorId, digest(key.idempotencyKey), lease],
      );
    });
  }

  /**
   * Locks the key and requires the caller's unexpired lease: a stale caller whose lease expired,
   * or whose key a retry took over, records nothing.
   */
  private async holdLease(
    scope: TransactionScope<DatabaseSchema>,
    key: SalesRequestKey,
    lease: string,
  ): Promise<void> {
    const held = await scope.client.query(
      `select 1 from sales_request_keys
       where organization_id = $1 and actor_id = $2 and key_digest = $3 and status = 'pending'
         and lease_token = $4 and lease_expires_at > clock_timestamp()
       limit 1 for update`,
      [key.organizationId, key.actorId, digest(key.idempotencyKey), lease],
    );
    if (held.rows.length !== 1) throw new Error('The sales request lease is no longer held.');
  }

  /** Finds the organization's request of the last 7 days. */
  private async recent(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
  ): Promise<SalesRequestReceipt | null> {
    const result = await scope.client.query(
      `select id, submitted_at from sales_requests
       where organization_id = $1
         and submitted_at > clock_timestamp() - make_interval(days => $2)
       order by submitted_at desc limit 1`,
      [organizationId, salesRequestWindowDays],
    );
    if (result.rows[0] === undefined) return null;
    const row = recentRow.parse(result.rows[0]);
    return { id: row.id, submittedAt: row.submitted_at.toISOString() };
  }

  /** Inserts the idempotency record of a key; a pending key gets a fresh lease token. */
  private async insertKey(
    scope: TransactionScope<DatabaseSchema>,
    key: SalesRequestKey,
    status: 'pending' | 'completed',
    result: SalesRequestResult | null,
  ): Promise<string | null> {
    const inserted = await scope.client.query(
      `insert into sales_request_keys (organization_id, actor_id, key_digest, body_digest, status,
         response_status, response_body, lease_expires_at, lease_token)
       values ($1, $2, $3, $4, $5, $6, $7::jsonb,
         case when $5 = 'pending' then clock_timestamp() + interval '2 minutes' end,
         case when $5 = 'pending' then gen_random_uuid() end)
       returning lease_token`,
      [
        key.organizationId,
        key.actorId,
        digest(key.idempotencyKey),
        digest(key.body),
        status,
        result === null ? null : responseStatus(result),
        result === null ? null : JSON.stringify(result),
      ],
    );
    return z.object({ lease_token: z.uuid().nullable() }).parse(inserted.rows[0]).lease_token;
  }

  /** Stores the final answer of a key. */
  private async completeKey(
    scope: TransactionScope<DatabaseSchema>,
    key: SalesRequestKey,
    result: SalesRequestResult,
  ): Promise<void> {
    await scope.client.query(
      `update sales_request_keys
       set status = 'completed', response_status = $4, response_body = $5::jsonb,
           lease_expires_at = null
       where organization_id = $1 and actor_id = $2 and key_digest = $3`,
      [
        key.organizationId,
        key.actorId,
        digest(key.idempotencyKey),
        responseStatus(result),
        JSON.stringify(result),
      ],
    );
  }

  /** Serializes the 7-day rule of one organization. */
  private async lock(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
  ): Promise<void> {
    await scope.client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
      `billing.sales-request:${organizationId.toLowerCase()}`,
    ]);
  }

  /** Refuses an explicit tenant different from the transaction context. */
  private assertTenant(scope: TransactionScope<DatabaseSchema>, organizationId: string): void {
    if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
      throw new Error('Sales request organization does not match the tenant scope.');
    }
  }
  // #endregion
}

/** HTTP status a stored answer replays with. */
function responseStatus(result: SalesRequestResult): number {
  return result.status === 'accepted' ? 202 : 409;
}

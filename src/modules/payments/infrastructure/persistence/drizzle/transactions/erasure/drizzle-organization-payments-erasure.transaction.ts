import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type TenantTransactionRunner,
  type TransactionScope,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { OpenCheckout } from '../../../../../application/models/erasure/open-checkout.model.js';
import type { OrganizationPaymentsErasure } from '../../../../../application/ports/outbound/transactions/erasure/organization-payments-erasure.port.js';
import { lockBillingEntitlement } from '../subscriptions/lock-billing-entitlement.transaction.js';

/**
 * Payments tables holding many rows per organization, in deletion order: the reconciliation
 * receipts reference the binding, which is deleted after them.
 */
const batchedTables = [
  'stripe_checkout_receipts',
  'stripe_checkout_attempts',
  'stripe_webhook_inbox',
  'stripe_reconciliation_receipts',
  'subscription_requests',
] as const;

/** Tables holding one row per organization, deleted once the batched tables are empty. */
const singleRowTables = [
  'stripe_bindings',
  'subscription_records',
  'stripe_subscription_snapshots',
] as const;

const checkoutRow = z.object({
  provider_key: z.string().min(1),
  provider_session_id: z.string().nullable(),
  provider_customer_id: z.string().nullable(),
  provider_started_at: z.date().nullable(),
  provider_expires_at: z.coerce.number().int().nullable(),
  resolved_at: z.date().nullable(),
  price_id: z.string().nullable(),
  quantity: z.coerce.number().int().positive().nullable(),
});

/** Maps a reservation sent to Stripe to what locates its session. */
function toOpenCheckout(row: z.output<typeof checkoutRow>, organizationId: string): OpenCheckout {
  const startedAt = row.provider_started_at;
  return {
    providerKey: row.provider_key,
    sessionId: row.provider_session_id,
    target:
      startedAt === null || row.price_id === null || row.quantity === null
        ? null
        : {
            organizationId,
            providerKey: row.provider_key,
            providerStartedAt: startedAt,
            sessionId: row.provider_session_id,
            ...(row.provider_customer_id === null ? {} : { customerId: row.provider_customer_id }),
            priceId: row.price_id,
            quantity: row.quantity,
            expiresAt: row.provider_expires_at ?? undefined,
          },
  };
}

const bindingRow = z.object({
  customer_id: z.string().regex(/^cus_[A-Za-z0-9_]{1,250}$/u),
  subscription_id: z.string().min(1),
});

/** Refuses an explicit organization different from the tenant transaction. */
function assertTenant(scope: TransactionScope<DatabaseSchema>, organizationId: string): void {
  if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
    throw new Error('The Payments erasure does not match the tenant scope.');
  }
}

/** Whether the subscription record holds an unresolved reservation, locking the record row. */
async function isReserved(
  scope: TransactionScope<DatabaseSchema>,
  organizationId: string,
): Promise<boolean> {
  const result = await scope.client.query(
    `select reservation_id is not null as reserved from subscription_records
     where organization_id = $1 limit 1 for update`,
    [organizationId],
  );
  return z.object({ reserved: z.boolean() }).optional().parse(result.rows[0])?.reserved ?? false;
}

/**
 * Ends the Payments data of a deleted organization in its tenant transactions. Each transaction
 * first takes the organization's deletion lock exclusively, so every guarded writer (a Checkout
 * dispatch, a reservation, an inbox admission) that passed its tombstone check has committed, then
 * the entitlement lock, as every Payments writer does, then the record row, so a settlement, a
 * commit or a backfill either finished before the batch or finds the binding gone.
 */
export class DrizzleOrganizationPaymentsErasure implements OrganizationPaymentsErasure {
  // #region Constructor
  /**
   * Receives the tenant runner and the fence that takes the organization's deletion lock
   * exclusively in the same transaction, before any reservation or binding is read.
   */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly excludeWriters: (organizationId: string) => Promise<void>,
  ) {}
  // #endregion

  // #region Methods
  /** Reads the binding and the Checkouts under the entitlement and record locks. */
  public readDeletionState(
    organizationId: string,
  ): ReturnType<OrganizationPaymentsErasure['readDeletionState']> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      assertTenant(scope, organizationId);
      // A Checkout dispatch or a reservation that passed its tombstone check commits first.
      await this.excludeWriters(organizationId);
      await lockBillingEntitlement(scope, organizationId, 'exclusive');
      if (await isReserved(scope, organizationId)) return { kind: 'reserved' } as const;
      const found = await scope.client.query(
        `select customer_id, subscription_id from stripe_bindings
         where organization_id = $1 limit 1 for update`,
        [organizationId],
      );
      const binding = found.rows[0] === undefined ? null : bindingRow.parse(found.rows[0]);
      const attempts = await scope.client.query(
        `select provider_key, provider_session_id, provider_customer_id, provider_started_at,
           provider_expires_at, resolved_at, price_id, quantity
         from stripe_checkout_attempts where organization_id = $1
         order by created_at, provider_key for update`,
        [organizationId],
      );
      const rows = z.array(checkoutRow).parse(attempts.rows);
      return {
        kind: 'ready',
        binding:
          binding === null
            ? null
            : { customerId: binding.customer_id, subscriptionId: binding.subscription_id },
        openCheckouts: rows
          .filter((row) => row.provider_started_at !== null && row.resolved_at === null)
          .map((row) => toOpenCheckout(row, organizationId)),
        checkouts: rows.map((row) => ({
          providerKey: row.provider_key,
          sessionId: row.provider_session_id,
        })),
      } as const;
    });
  }

  /** Deletes one batch of every table, the single-row tables once the others are empty. */
  public eraseBatch(organizationId: string, limit: number): Promise<'more' | 'done' | 'reserved'> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      assertTenant(scope, organizationId);
      // A Checkout dispatch or a reservation that passed its tombstone check commits first.
      await this.excludeWriters(organizationId);
      await lockBillingEntitlement(scope, organizationId, 'exclusive');
      if (await isReserved(scope, organizationId)) return 'reserved';
      let remaining = false;
      for (const table of batchedTables) {
        const deleted = await scope.client.query(
          `delete from ${table} where ctid = any(array(
             select ctid from ${table} where organization_id = $1 limit $2)) returning 1`,
          [organizationId, limit],
        );
        if (deleted.rows.length >= limit) remaining = true;
      }
      if (remaining) return 'more';
      for (const table of singleRowTables) {
        await scope.client.query(`delete from ${table} where organization_id = $1`, [
          organizationId,
        ]);
      }
      return 'done';
    });
  }
  // #endregion
}

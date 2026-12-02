import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type TenantTransactionRunner,
  type TransactionScope,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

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
 * takes the entitlement lock first, as every Payments writer does, then the record row, so a
 * settlement, a commit or a backfill either finished before the batch or finds the binding gone.
 */
export class DrizzleOrganizationPaymentsErasure implements OrganizationPaymentsErasure {
  // #region Constructor
  /** Receives the tenant runner. */
  public constructor(private readonly tenant: TenantTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Reads the binding under the entitlement and record locks. */
  public readBinding(
    organizationId: string,
  ): ReturnType<OrganizationPaymentsErasure['readBinding']> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      assertTenant(scope, organizationId);
      await lockBillingEntitlement(scope, organizationId, 'exclusive');
      if (await isReserved(scope, organizationId)) return { kind: 'reserved' } as const;
      const found = await scope.client.query(
        `select customer_id, subscription_id from stripe_bindings
         where organization_id = $1 limit 1 for update`,
        [organizationId],
      );
      if (found.rows[0] === undefined) return { kind: 'unbound' } as const;
      const binding = bindingRow.parse(found.rows[0]);
      return {
        kind: 'bound',
        customerId: binding.customer_id,
        subscriptionId: binding.subscription_id,
      } as const;
    });
  }

  /** Deletes one batch of every table, the single-row tables once the others are empty. */
  public eraseBatch(organizationId: string, limit: number): Promise<'more' | 'done' | 'reserved'> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      assertTenant(scope, organizationId);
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

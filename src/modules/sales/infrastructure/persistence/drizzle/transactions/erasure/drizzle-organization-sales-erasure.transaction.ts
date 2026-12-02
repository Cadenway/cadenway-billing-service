import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type TenantTransactionRunner,
} from '@cadenway/nest-common/database';

import type { OrganizationSalesErasure } from '../../../../../application/ports/outbound/transactions/erasure/organization-sales-erasure.port.js';

const tables = ['sales_request_keys', 'sales_requests'] as const;

/** Deletes the sales rows of a deleted organization in its tenant transactions. */
export class DrizzleOrganizationSalesErasure implements OrganizationSalesErasure {
  // #region Constructor
  /** Receives the tenant runner. */
  public constructor(private readonly tenant: TenantTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Deletes one batch of each table. */
  public eraseBatch(organizationId: string, limit: number): Promise<'more' | 'done'> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('The sales erasure does not match the tenant scope.');
      }
      let remaining = false;
      for (const table of tables) {
        const deleted = await scope.client.query(
          `delete from ${table} where ctid = any(array(
             select ctid from ${table} where organization_id = $1 limit $2)) returning 1`,
          [organizationId, limit],
        );
        if (deleted.rows.length >= limit) remaining = true;
      }
      return remaining ? 'more' : 'done';
    });
  }
  // #endregion
}

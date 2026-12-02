import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type TenantTransactionRunner,
} from '@cadenway/nest-common/database';

import type { OrganizationRowsEraser } from '../../../../../application/ports/outbound/billing/rows/organization-rows-eraser.port.js';

/**
 * Kit tables keyed by organization that a deleted organization no longer needs: the stored
 * responses of `Idempotency-Key` routes and the consumed event versions. `outbox_events` is left
 * to the relay, which publishes the pending rows and purges sent ones after 7 days;
 * `processed_events` holds no organization.
 */
const tables = ['idempotency_keys', 'event_versions'] as const;

/** Rows deleted per table and transaction. */
const batchSize = 500;

/** Erases the kit rows of a deleted organization in its tenant transactions. */
export class DrizzlePlatformRowsErasure implements OrganizationRowsEraser {
  // #region Properties
  /** The kit tables belong to the Platform module. */
  public readonly owner = 'platform';
  // #endregion

  // #region Constructor
  /** Receives the tenant runner. */
  public constructor(private readonly tenant: TenantTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Deletes one batch of each kit table. */
  public erase(organizationId: string): Promise<'more' | 'done'> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('The kit rows erasure does not match the tenant scope.');
      }
      let remaining = false;
      for (const table of tables) {
        const deleted = await scope.client.query(
          `delete from ${table} where ctid = any(array(
             select ctid from ${table} where organization_id = $1 limit $2)) returning 1`,
          [organizationId, batchSize],
        );
        if (deleted.rows.length >= batchSize) remaining = true;
      }
      return remaining ? 'more' : 'done';
    });
  }
  // #endregion
}

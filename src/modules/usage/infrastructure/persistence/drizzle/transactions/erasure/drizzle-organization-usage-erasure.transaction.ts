import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type TenantTransactionRunner,
} from '@cadenway/nest-common/database';

import type { OrganizationUsageErasure } from '../../../../../application/ports/outbound/transactions/erasure/organization-usage-erasure.port.js';

/**
 * Usage tables in deletion order: observations and intents reference a generation, generations
 * reference the organization row, which goes last.
 */
const batchedTables = [
  'usage_observations',
  'usage_threshold_intents',
  'usage_period_counters',
  'usage_monthly_thresholds',
  'usage_generations',
] as const;

/**
 * Erases the Usage rows of a deleted organization in its tenant transactions. Each batch first
 * locks the organization row, as every projection writer does, so a write in flight commits
 * before the batch and is erased with it.
 */
export class DrizzleOrganizationUsageErasure implements OrganizationUsageErasure {
  // #region Constructor
  /** Receives the tenant runner. */
  public constructor(private readonly tenant: TenantTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Deletes one batch of every table, the organization row once the others are empty. */
  public eraseBatch(organizationId: string, limit: number): Promise<'more' | 'done'> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('The Usage erasure does not match the tenant scope.');
      }
      await scope.client.query(
        'select 1 from usage_organizations where organization_id = $1 for update',
        [organizationId],
      );
      let remaining = false;
      for (const table of batchedTables) {
        const deleted = await scope.client.query(
          `delete from ${table} where ctid = any(array(
             select ctid from ${table} where organization_id = $1 limit $2)) returning 1`,
          [organizationId, limit],
        );
        if (deleted.rows.length >= limit) {
          remaining = true;
          // A generation still referenced by remaining observations waits for the next batch.
          if (table !== 'usage_generations') break;
        }
      }
      if (remaining) return 'more';
      await scope.client.query('delete from usage_organizations where organization_id = $1', [
        organizationId,
      ]);
      return 'done';
    });
  }
  // #endregion
}

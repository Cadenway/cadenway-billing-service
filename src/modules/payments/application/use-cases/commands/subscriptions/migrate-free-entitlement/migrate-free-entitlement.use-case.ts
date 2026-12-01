import type { FreeEntitlementMigrationStore } from '../../../../ports/outbound/transactions/subscriptions/free-entitlement-migration-store.port.js';
import type { MigrateFreeEntitlementInput } from './migrate-free-entitlement.input.js';

/**
 * Moves an organization on the former Free limits (five seats, 2,000,000,000 bytes) to the
 * current Free allowance (ten seats, 5,000,000,000 bytes) at its next entitlement version, as
 * `getBillingEntitlementInternal` and `subscription.changed.v1` describe. Organizations with any
 * other entitlement are left unchanged, so the migration can run again safely.
 */
export class MigrateFreeEntitlement {
  // #region Constructor
  /** Binds the tenant store, the former limits and the current allowance. */
  public constructor(
    private readonly store: FreeEntitlementMigrationStore,
    private readonly former: { readonly seats: number; readonly storageBytes: number },
    private readonly allowance: { readonly seats: number; readonly storageBytes: number },
  ) {}
  // #endregion

  // #region Methods
  /** Commits the next version once; a repeated call answers `unchanged`. */
  public execute(input: MigrateFreeEntitlementInput): Promise<'migrated' | 'unchanged'> {
    return this.store.migrate(input.organizationId, this.former, this.allowance);
  }
  // #endregion
}

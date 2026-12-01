/** Commits the current Free allowance over a former Free entitlement in a tenant transaction. */
export interface FreeEntitlementMigrationStore {
  // #region Properties
  /**
   * Under the entitlement lock, when the organization's entitlement is Free with the former
   * limits (the version-zero baseline or a committed Free snapshot), commits a Free snapshot with
   * `allowance` at the next version with `subscription.changed.v1`, and the next record version
   * with `subscription.changed.v2` when the organization has a record. `unchanged` otherwise.
   */
  readonly migrate: (
    organizationId: string,
    former: { readonly seats: number; readonly storageBytes: number },
    allowance: { readonly seats: number; readonly storageBytes: number },
  ) => Promise<'migrated' | 'unchanged'>;
  // #endregion
}

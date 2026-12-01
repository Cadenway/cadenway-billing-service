/** Moves an organization on the former Free limits to the current allowance, in Payments. */
export interface FreeEntitlementMigrator {
  // #region Properties
  /** Runs in the organization's tenant scope; `unchanged` for any other entitlement. */
  readonly migrate: (organizationId: string) => Promise<'migrated' | 'unchanged'>;
  // #endregion
}

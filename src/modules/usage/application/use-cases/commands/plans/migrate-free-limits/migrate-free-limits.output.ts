/** What one pass of the Free limits migration did. */
export interface MigrateFreeLimitsOutput {
  // #region Properties
  /** Organizations whose entitlement moved to the current Free allowance. */
  readonly migrated: number;

  /** Organizations already migrated or not on the Free plan. */
  readonly unchanged: number;

  /** Organizations the migration could not handle; the next round tries them again. */
  readonly failed: readonly { readonly organizationId: string; readonly error: unknown }[];
  // #endregion
}

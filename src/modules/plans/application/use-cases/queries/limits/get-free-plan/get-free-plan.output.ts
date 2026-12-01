/** The Free allowance Billing commits, and the legacy baseline of version zero. */
export interface GetFreePlanOutput {
  // #region Properties
  /** Stable identifier of the Free plan. */
  readonly id: 'free';

  /** Included seats for owners, administrators and members that Billing commits for Free. */
  readonly seats: number;

  /** Included verified attachment storage in bytes that Billing commits for Free. */
  readonly storageBytes: number;

  /**
   * The version-zero baseline (five seats, 2,000,000,000 bytes), which `getBillingEntitlement`
   * answers before any committed entitlement and the Free limits migration replaces.
   */
  readonly legacy: { readonly seats: number; readonly storageBytes: number };

  /**
   * Every Free allowance a committed Free snapshot may carry, the former and the current one,
   * whatever the flag: the flag decides only what a new commit writes, so a snapshot migrated
   * before a rollback stays valid.
   */
  readonly accepted: readonly { readonly seats: number; readonly storageBytes: number }[];
  // #endregion
}

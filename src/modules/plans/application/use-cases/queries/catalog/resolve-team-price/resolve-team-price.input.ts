/** The Checkout interval to price. */
export interface ResolveTeamPriceInput {
  // #region Properties
  /** Requested interval; absent for the configured Checkout price. */
  readonly interval?: string | undefined;
  // #endregion
}

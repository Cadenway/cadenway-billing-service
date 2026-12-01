/** Billing's configuration of the Team prices it offers. */
export interface TeamPriceSettings {
  // #region Properties
  /** Allowed Team Stripe Prices offered through the catalog and Checkout, at most one per interval. */
  readonly offeredPriceIds: readonly string[];

  /** Stripe Price Checkout uses when a request names no interval. */
  readonly checkoutPriceId: string | undefined;
  // #endregion
}

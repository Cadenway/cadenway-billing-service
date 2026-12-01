/** The allowed Team Stripe Price for an interval. */
export interface ResolveTeamPriceOutput {
  // #region Properties
  /** Stripe Price identifier. */
  readonly priceId: string;

  /** Interval of the price. */
  readonly interval: 'month' | 'year';
  // #endregion
}

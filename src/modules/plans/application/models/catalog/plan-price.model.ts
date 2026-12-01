/** An active recurring per-seat Stripe Price, described without its provider identifier. */
export interface PlanPrice {
  // #region Properties
  /** Recurrence of the price. */
  readonly interval: 'month' | 'year';

  /** Amount per seat for one interval, in the currency's smallest unit. */
  readonly unitAmountMinorUnits: number;

  /** Upper-case ISO 4217 currency code. */
  readonly currency: string;

  /** Whether the amount includes taxes. */
  readonly taxBehavior: 'exclusive' | 'inclusive' | 'unspecified';
  // #endregion
}

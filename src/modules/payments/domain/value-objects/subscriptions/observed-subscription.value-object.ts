/** The bound Stripe subscription as an authenticated read shows it, with its schedule. */
export interface ObservedSubscription {
  // #region Properties
  /** Stripe subscription identifier. */
  readonly subscriptionId: string;

  /** Raw Stripe status, such as `active` or `past_due`. */
  readonly status: string;

  /** The single licensed seat item, `null` when the items cannot prove one. */
  readonly item: {
    readonly priceId: string;
    readonly interval: string;
    readonly unitAmountMinorUnits: number;
    readonly currency: string;
    readonly quantity: number;
    readonly periodStart: Date;
    readonly periodEnd: Date;
  } | null;

  /** Whether Stripe ends the subscription at the end of the period. */
  readonly cancelAtPeriodEnd: boolean;

  /** Attached subscription schedule, `null` when none manages the subscription. */
  readonly scheduleId: string | null;

  /** Quantity of the schedule phase starting at the renewal, `null` without such a phase. */
  readonly renewalPhaseQuantity: number | null;
  // #endregion
}

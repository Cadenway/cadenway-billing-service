/**
 * The committed subscription record of an organization (`BillingSubscriptionDetails` of
 * `components/billing-subscription.yaml`). Its version grows by one with every change of plan,
 * status, price, period, billed quantity, entitlement or scheduled change; zero means the
 * organization never had a paid subscription.
 */
export interface SubscriptionRecord {
  // #region Properties
  /** Version of the record, the `ETag` of the billing routes. */
  readonly version: number;

  /** Committed plan. */
  readonly plan: 'free' | 'team';

  /** Stripe status in contract form, `none` without a paid subscription. */
  readonly status: 'none' | 'active' | 'trialing' | 'past-due' | 'unpaid' | 'paused' | 'incomplete';

  /** Bound Stripe subscription, `null` without one. */
  readonly subscriptionId: string | null;

  /** Price per seat of the paid subscription, with its Stripe identifier kept inside Billing. */
  readonly price: {
    readonly priceId: string;
    readonly interval: string;
    readonly unitAmountMinorUnits: number;
    readonly currency: string;
  } | null;

  /** Current billing period; `end` is the renewal. */
  readonly billingPeriod: { readonly start: Date; readonly end: Date } | null;

  /** Seats billed for the current period. */
  readonly seatQuantity: number | null;

  /** Stripe subscription schedule that carries a scheduled seat decrease. */
  readonly scheduleId: string | null;

  /** Seat decrease scheduled for the renewal. */
  readonly scheduledSeatChange: {
    readonly requestedQuantity: number;
    readonly quantity: number;
    readonly effectiveAt: Date;
  } | null;

  /** Return to Free scheduled for the end of the period. */
  readonly scheduledPlanChange: { readonly plan: 'free'; readonly effectiveAt: Date } | null;

  /**
   * Quantity the owner requested for a decrease Stripe applied at the renewal, kept until Billing
   * sets the period to the greater of it and the active seats read then. Internal to Billing.
   */
  readonly renewalSeatFloor?: number | null;
  // #endregion
}

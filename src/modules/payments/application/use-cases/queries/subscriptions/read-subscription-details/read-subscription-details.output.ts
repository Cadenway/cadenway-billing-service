import type { StripeSubscriptionParts } from '../../../../models/subscriptions/stripe-subscription-parts.model.js';

/** `BillingSubscriptionDetails` without the seats in use, which Usage measures. */
export interface ReadSubscriptionDetailsOutput extends StripeSubscriptionParts {
  // #region Properties
  /** Committed plan. */
  readonly plan: 'free' | 'team';

  /** Stripe status of the paid subscription, `none` without one. */
  readonly status: string;

  /** Version of the subscription record, the `ETag`. */
  readonly version: number;

  /** Seat limit of the committed entitlement and the billed quantity. */
  readonly seats: { readonly limit: number; readonly quantity: number | null };

  /** Scheduled seat decrease. */
  readonly scheduledSeatChange: {
    readonly requestedQuantity: number;
    readonly quantity: number;
    readonly effectiveAt: string;
  } | null;

  /** Scheduled return to Free. */
  readonly scheduledPlanChange: { readonly plan: 'free'; readonly effectiveAt: string } | null;
  // #endregion
}

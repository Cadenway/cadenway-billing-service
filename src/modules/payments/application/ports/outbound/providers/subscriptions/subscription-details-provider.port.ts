import type { StripeSubscriptionParts } from '../../../../models/subscriptions/stripe-subscription-parts.model.js';

/** Reads the Stripe parts of the subscription details within the route budget. */
export interface SubscriptionDetailsProvider {
  // #region Properties
  /**
   * Reads the price, period and next invoice of the subscription when there is one, and the
   * default payment method and billing details of the customer when there is one. Never throws:
   * an unanswered part is `null` and listed in `partial`.
   */
  readonly read: (binding: {
    readonly customerId: string | null;
    readonly subscriptionId: string | null;
  }) => Promise<StripeSubscriptionParts>;
  // #endregion
}

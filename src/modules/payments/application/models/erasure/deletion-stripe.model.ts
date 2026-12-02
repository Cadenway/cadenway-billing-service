import type { CheckoutSessionExpirer } from '../../ports/outbound/providers/checkout/checkout-session-expirer.port.js';
import type { CheckoutSessionFinder } from '../../ports/outbound/providers/checkout/checkout-session-finder.port.js';
import type { StripeCheckoutSessionReader } from '../../ports/outbound/providers/checkout/stripe-checkout-session-reader.port.js';
import type { SubscriptionCancellationProvider } from '../../ports/outbound/providers/subscriptions/subscription-cancellation-provider.port.js';

/** Stripe operations of the deletion; `null` without a configured Stripe key. */
export interface DeletionStripe {
  // #region Properties
  /** Cancels a subscription at once and reads its status. */
  readonly subscriptions: SubscriptionCancellationProvider;

  /** Finds, reads and expires the Checkout sessions of the organization. */
  readonly checkouts: {
    readonly find: CheckoutSessionFinder['find'];
    readonly read: StripeCheckoutSessionReader['retrieve'];
    readonly expire: CheckoutSessionExpirer['expire'];
  };
  // #endregion
}

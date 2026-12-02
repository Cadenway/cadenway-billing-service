import type { CheckoutRecoveryTarget } from '../checkout/checkout-recovery-target.model.js';

/** A Checkout reservation sent to Stripe and not resolved yet, whose session may still be open. */
export interface OpenCheckout {
  // #region Properties
  /** Billing's client reference of the session. */
  readonly providerKey: string;

  /** The Stripe session, when Billing committed it. */
  readonly sessionId: string | null;

  /**
   * What locates the session at Stripe when its id was never committed; `null` for a reservation
   * of an earlier binary without the price and quantity of its request.
   */
  readonly target: CheckoutRecoveryTarget | null;
  // #endregion
}

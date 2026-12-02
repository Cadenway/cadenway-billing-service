/** A Checkout named by a verified Stripe delivery. */
export interface CheckDeletedStripeCheckoutInput {
  // #region Properties
  /** Billing's client reference of the session, when the delivery carries it. */
  readonly providerKey: string | null;

  /** The Stripe session of the delivery, when known. */
  readonly sessionId: string | null;
  // #endregion
}

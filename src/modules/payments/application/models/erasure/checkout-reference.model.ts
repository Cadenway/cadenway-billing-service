/** The Stripe identity of one hosted Checkout of an organization. */
export interface CheckoutReference {
  // #region Properties
  /** Billing's client reference of the session (`checkout_...`), unique across organizations. */
  readonly providerKey: string;

  /** The Stripe session (`cs_...`), when Billing committed it. */
  readonly sessionId: string | null;
  // #endregion
}

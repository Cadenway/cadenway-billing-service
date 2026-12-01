/** Creates Stripe Billing Portal sessions outside any database transaction. */
export interface BillingPortalProvider {
  // #region Properties
  /**
   * Creates a session for the customer with Billing's configured portal configuration and
   * returns its short-lived URL; throws when Stripe cannot create it.
   */
  readonly open: (input: {
    readonly customerId: string;
    readonly returnUrl: string;
    readonly flow: 'overview' | 'payment-method-update';
  }) => Promise<string>;
  // #endregion
}

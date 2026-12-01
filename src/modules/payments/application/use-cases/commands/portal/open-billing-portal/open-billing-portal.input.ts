/** An owner's request for a Stripe Billing Portal session. */
export interface OpenBillingPortalInput {
  // #region Properties
  /** Organization of the verified token. */
  readonly organizationId: string;

  /** Portal page to open. */
  readonly flow: 'overview' | 'payment-method-update';

  /** Validated web application path to return to; the configured Facturation page when absent. */
  readonly returnPath?: string | undefined;
  // #endregion
}

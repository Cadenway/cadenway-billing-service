/**
 * The parts of `BillingSubscriptionDetails` Billing reads from Stripe on request. A part Stripe
 * could not answer in time is `null` and named in `partial`.
 */
export interface StripeSubscriptionParts {
  // #region Properties
  /** Current price per seat. */
  readonly price: {
    readonly interval: string;
    readonly unitAmountMinorUnits: number;
    readonly currency: string;
    readonly taxBehavior: string;
  } | null;

  /** Current billing period. */
  readonly billingPeriod: { readonly start: string; readonly end: string } | null;

  /** Next invoice Stripe will issue. */
  readonly upcomingInvoice: {
    readonly totalMinorUnits: number;
    readonly currency: string;
    readonly issuesAt: string;
    readonly reason: string;
  } | null;

  /** Default payment method summary. */
  readonly paymentMethod: {
    readonly type: string;
    readonly brand: string | null;
    readonly last4: string | null;
    readonly expiryMonth: number | null;
    readonly expiryYear: number | null;
  } | null;

  /** Billing details of the customer. */
  readonly billingContact: {
    readonly name: string | null;
    readonly email: string | null;
    readonly address: {
      readonly line1: string | null;
      readonly line2: string | null;
      readonly postalCode: string | null;
      readonly city: string | null;
      readonly state: string | null;
      readonly country: string | null;
    } | null;
    readonly taxIds: readonly { readonly type: string; readonly value: string }[];
  } | null;

  /** Parts that could not be read in time. */
  readonly partial: readonly (
    'price' | 'billingPeriod' | 'upcomingInvoice' | 'paymentMethod' | 'billingContact'
  )[];
  // #endregion
}

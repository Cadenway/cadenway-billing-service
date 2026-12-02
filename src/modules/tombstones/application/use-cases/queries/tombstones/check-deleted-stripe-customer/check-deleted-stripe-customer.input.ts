/** A Stripe customer named by a verified Stripe delivery. */
export interface CheckDeletedStripeCustomerInput {
  // #region Properties
  /** The `cus_` identifier of the delivery. */
  readonly customerId: string;
  // #endregion
}

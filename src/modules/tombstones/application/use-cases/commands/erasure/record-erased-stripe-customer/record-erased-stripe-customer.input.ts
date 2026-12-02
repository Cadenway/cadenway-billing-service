/** The Stripe customer a deleted organization was bound to. */
export interface RecordErasedStripeCustomerInput {
  // #region Properties
  /** The deleted organization, the tenant of the current context. */
  readonly organizationId: string;

  /** Its `cus_` identifier, read from the binding before the binding is erased. */
  readonly customerId: string;
  // #endregion
}

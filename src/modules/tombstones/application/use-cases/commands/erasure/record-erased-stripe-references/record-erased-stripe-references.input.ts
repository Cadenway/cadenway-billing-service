/** The Stripe identities a deleted organization used, read before its rows are erased. */
export interface RecordErasedStripeReferencesInput {
  // #region Properties
  /** The deleted organization, the tenant of the current context. */
  readonly organizationId: string;

  /** Its Stripe customer (`cus_...`), `null` when it never had one. */
  readonly customerId: string | null;

  /** Its Checkouts: Billing's client reference and the Stripe session when known. */
  readonly checkouts: readonly {
    readonly providerKey: string;
    readonly sessionId: string | null;
  }[];
  // #endregion
}

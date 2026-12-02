/**
 * The tombstones of organizations deleted for good, owned by the Tombstones module. Payments drops
 * every change and Stripe delivery of a deleted organization (`openapi/internal/billing-service.yaml`,
 * "Deletion of an organization").
 */
export interface DeletedOrganizationReader {
  // #region Properties
  /**
   * Whether the organization is deleted, checked in the caller's tenant transaction when one is
   * open, under the organization's deletion lock: a writer that checks it before writing cannot
   * recreate rows of a deleted organization.
   */
  readonly isDeleted: (organizationId: string) => Promise<boolean>;

  /** Whether a Stripe customer belonged to an organization deleted since, outside transactions. */
  readonly isStripeCustomerDeleted: (customerId: string) => Promise<boolean>;

  /**
   * Whether a Checkout, by Billing's client reference or by Stripe session, belonged to an
   * organization deleted since, outside transactions.
   */
  readonly isCheckoutDeleted: (checkout: {
    readonly providerKey: string | null;
    readonly sessionId: string | null;
  }) => Promise<boolean>;
  // #endregion
}

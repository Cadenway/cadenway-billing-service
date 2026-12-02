/** The deleted organization whose Stripe subscription ends now. */
export interface CancelDeletedOrganizationSubscriptionInput {
  // #region Properties
  /** The deleted organization, the tenant of the current context. */
  readonly organizationId: string;

  /**
   * Seed of the provider idempotency key, stable for the deletion: the id of
   * `organization.deleted.v1`, or the id Billing generated for a recovered deletion.
   */
  readonly erasureKey: string;
  // #endregion
}

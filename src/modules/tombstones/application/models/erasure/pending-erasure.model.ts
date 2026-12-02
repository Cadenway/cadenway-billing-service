/** A deleted organization whose Billing rows are still to be erased. */
export interface PendingErasure {
  // #region Properties
  /** The deleted organization. */
  readonly organizationId: string;

  /**
   * Seed of the provider idempotency key of the Stripe cancellation: the id of the
   * `organization.deleted.v1` event when Billing learned the deletion from it, otherwise an id
   * Billing generated when it recovered the deletion from organization-service's export.
   */
  readonly erasureKey: string;

  /** Erasure attempts already deferred or failed. */
  readonly attempts: number;
  // #endregion
}

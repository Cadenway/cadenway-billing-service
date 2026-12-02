/** A deleted organization to erase. */
export interface EraseDeletedOrganizationInput {
  // #region Properties
  /** The deleted organization. */
  readonly organizationId: string;

  /** Seed of the provider idempotency key of its Stripe cancellation. */
  readonly erasureKey: string;
  // #endregion
}

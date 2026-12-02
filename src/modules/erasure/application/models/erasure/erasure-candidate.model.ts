/** A deleted organization whose erasure is due. */
export interface ErasureCandidate {
  // #region Properties
  /** The deleted organization. */
  readonly organizationId: string;

  /** Seed of the provider idempotency key of its Stripe cancellation, stable for the deletion. */
  readonly erasureKey: string;

  /** Attempts already deferred or failed. */
  readonly attempts: number;
  // #endregion
}

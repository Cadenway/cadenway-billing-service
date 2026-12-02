/** Where the Stripe subscription of a deleted organization stands. */
export interface CancelDeletedOrganizationSubscriptionOutput {
  // #region Properties
  /**
   * `cancelled` once Stripe shows the bound subscription ended, `unbound` without a Stripe
   * binding, `deferred` when the cancellation must be tried again later (a reservation still
   * unresolved, Stripe unavailable or not configured, or a status still live).
   */
  readonly status: 'cancelled' | 'unbound' | 'deferred';

  /** The bound Stripe customer, kept for the deliveries after the erasure; `null` when unbound. */
  readonly customerId: string | null;
  // #endregion
}

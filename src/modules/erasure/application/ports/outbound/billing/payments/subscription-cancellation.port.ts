/** Ends the Stripe subscription of a deleted organization, through the Payments module. */
export interface SubscriptionCancellation {
  // #region Properties
  /**
   * Expires the open Checkout sessions and cancels at once the subscriptions of the organization,
   * in its context. `deferred` means try again later; `customerId` is its Stripe customer,
   * `null` without one, and `checkouts` every Checkout it started.
   */
  readonly cancel: (
    organizationId: string,
    erasureKey: string,
  ) => Promise<{
    readonly status: 'cancelled' | 'unbound' | 'deferred';
    readonly customerId: string | null;
    readonly checkouts: readonly {
      readonly providerKey: string;
      readonly sessionId: string | null;
    }[];
  }>;
  // #endregion
}

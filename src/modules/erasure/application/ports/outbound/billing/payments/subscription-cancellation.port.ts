/** Ends the Stripe subscription of a deleted organization, through the Payments module. */
export interface SubscriptionCancellation {
  // #region Properties
  /**
   * Cancels the bound subscription at once, in the organization's context. `deferred` means try
   * again later; `customerId` is the bound Stripe customer, `null` without a binding.
   */
  readonly cancel: (
    organizationId: string,
    erasureKey: string,
  ) => Promise<{
    readonly status: 'cancelled' | 'unbound' | 'deferred';
    readonly customerId: string | null;
  }>;
  // #endregion
}

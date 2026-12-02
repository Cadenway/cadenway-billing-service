/**
 * Tenant transactions that end the payments of a deleted organization: the read of its Stripe
 * binding before the cancellation, then the erasure of every Payments row of the organization in
 * bounded batches.
 */
export interface OrganizationPaymentsErasure {
  // #region Properties
  /**
   * Reads the bound Stripe customer and subscription under the entitlement and record locks.
   * `reserved` while a subscription mutation reservation is unresolved: the cancellation waits for
   * its holder or the recovery worker, so it never races a mutation in flight.
   */
  readonly readBinding: (
    organizationId: string,
  ) => Promise<
    | { readonly kind: 'reserved' }
    | { readonly kind: 'unbound' }
    | { readonly kind: 'bound'; readonly customerId: string; readonly subscriptionId: string }
  >;

  /**
   * Deletes at most `limit` rows of each Payments table of the organization in one transaction,
   * under the entitlement lock every Payments writer takes. `more` while rows remain, `done` once
   * none remains, `reserved` while a reservation is unresolved.
   */
  readonly eraseBatch: (
    organizationId: string,
    limit: number,
  ) => Promise<'more' | 'done' | 'reserved'>;
  // #endregion
}

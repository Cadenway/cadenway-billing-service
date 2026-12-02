import type { CheckoutReference } from '../../../../models/erasure/checkout-reference.model.js';
import type { OpenCheckout } from '../../../../models/erasure/open-checkout.model.js';

/**
 * Tenant transactions that end the payments of a deleted organization: the read of its Stripe
 * binding and Checkouts before the cancellation, then the erasure of every Payments row of the
 * organization in bounded batches.
 */
export interface OrganizationPaymentsErasure {
  // #region Properties
  /**
   * Reads, under the entitlement and record locks, the bound Stripe customer and subscription, the
   * Checkout reservations sent to Stripe and not resolved, and the references of every Checkout of
   * the organization. `reserved` while a subscription mutation reservation is unresolved: the
   * cancellation waits for its holder or the recovery worker, so it never races a mutation in
   * flight.
   */
  readonly readDeletionState: (organizationId: string) => Promise<
    | { readonly kind: 'reserved' }
    | {
        readonly kind: 'ready';
        readonly binding: { readonly customerId: string; readonly subscriptionId: string } | null;
        readonly openCheckouts: readonly OpenCheckout[];
        readonly checkouts: readonly CheckoutReference[];
      }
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

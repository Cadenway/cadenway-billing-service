import type { CheckoutReference } from '../../../../models/erasure/checkout-reference.model.js';

/** Where the Stripe subscriptions and Checkouts of a deleted organization stand. */
export interface CancelDeletedOrganizationSubscriptionOutput {
  // #region Properties
  /**
   * `cancelled` once Stripe shows every open Checkout ended and every subscription of the
   * organization (the bound one and those of Checkouts that completed meanwhile) ended, `unbound`
   * when the organization had neither, `deferred` when it must be tried again later (a
   * reservation still unresolved, Stripe unavailable or not configured, a session or a
   * subscription Stripe does not show ended yet).
   */
  readonly status: 'cancelled' | 'unbound' | 'deferred';

  /** The Stripe customer of the organization, kept for the deliveries after the erasure. */
  readonly customerId: string | null;

  /**
   * Every Checkout of the organization with the session ids learned meanwhile, kept for the
   * Checkout deliveries after the erasure.
   */
  readonly checkouts: readonly CheckoutReference[];
  // #endregion
}

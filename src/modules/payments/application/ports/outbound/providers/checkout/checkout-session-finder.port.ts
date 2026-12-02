import type { CheckoutRecoveryTarget } from '../../../../models/checkout/checkout-recovery-target.model.js';

/** Finds the Stripe session of a Checkout reservation, outside any database transaction. */
export interface CheckoutSessionFinder {
  // #region Properties
  /**
   * `found` with the session, `absent` only when Stripe answered for the whole creation window
   * of the reservation without any session of it, `unknown` for anything else (a provider error,
   * a timeout, a malformed or ambiguous answer). Never rejects.
   */
  readonly find: (
    target: CheckoutRecoveryTarget,
  ) => Promise<
    | { readonly status: 'found'; readonly sessionId: string }
    | { readonly status: 'absent' | 'unknown' }
  >;
  // #endregion
}

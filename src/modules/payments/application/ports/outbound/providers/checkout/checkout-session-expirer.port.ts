/** Ends an open hosted Checkout session at Stripe, outside any database transaction. */
export interface CheckoutSessionExpirer {
  // #region Properties
  /**
   * Expires the session with the idempotency key `idempotencyKey`: `applied` when Stripe accepted
   * it, `refused` for a definite refusal (a session already complete or expired included),
   * `uncertain` otherwise.
   */
  readonly expire: (
    sessionId: string,
    idempotencyKey: string,
  ) => Promise<'applied' | 'refused' | 'uncertain'>;
  // #endregion
}

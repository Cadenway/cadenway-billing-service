/**
 * Cancels a Stripe subscription at once for a deleted organization and reads its status, outside
 * any database transaction, with a client timeout shorter than `deadline`.
 */
export interface SubscriptionCancellationProvider {
  // #region Properties
  /**
   * Cancels the subscription now, without proration and without a final invoice, with an
   * idempotency key derived from `providerKey`: `applied` when Stripe accepted it, `refused` for a
   * definite refusal (an already cancelled subscription included), `uncertain` otherwise.
   */
  readonly cancel: (input: {
    readonly subscriptionId: string;
    readonly providerKey: string;
    readonly deadline: Date;
  }) => Promise<'applied' | 'refused' | 'uncertain'>;

  /** Reads the Stripe status of the subscription; throws when Stripe cannot answer in time. */
  readonly readStatus: (subscriptionId: string, deadline: Date) => Promise<string>;
  // #endregion
}

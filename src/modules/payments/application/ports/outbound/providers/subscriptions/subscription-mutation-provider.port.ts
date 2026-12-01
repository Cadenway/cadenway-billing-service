import type { ObservedSubscription } from '../../../../../domain/value-objects/subscriptions/observed-subscription.value-object.js';
import type { SubscriptionMutation } from '../../../../../domain/value-objects/subscriptions/subscription-mutation.value-object.js';

/**
 * Sends subscription mutations to Stripe and reads the result back, outside any database
 * transaction. Every call uses a client timeout shorter than the lease and none starts once
 * `deadline` is too close.
 */
export interface SubscriptionMutationProvider {
  // #region Properties
  /**
   * Sends the intended change with idempotency keys derived from `providerKey`: `applied` when
   * Stripe accepted every request, `refused` for a definite Stripe refusal, `uncertain` for a
   * timeout, a connection loss, a server error or a deadline reached before a call.
   */
  readonly apply: (input: {
    readonly mutation: SubscriptionMutation;
    readonly providerKey: string;
    readonly deadline: Date;
  }) => Promise<'applied' | 'refused' | 'uncertain'>;

  /** Reads the subscription with its schedule; throws when Stripe cannot answer in time. */
  readonly observe: (subscriptionId: string, deadline?: Date) => Promise<ObservedSubscription>;
  // #endregion
}

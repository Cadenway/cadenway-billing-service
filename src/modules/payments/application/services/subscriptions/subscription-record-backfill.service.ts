import type { StripeBindingReader } from '../../ports/outbound/persistence/subscriptions/stripe-binding-reader.port.js';
import type { StripeSubscriptionProvider } from '../../ports/outbound/providers/subscriptions/stripe-subscription-provider.port.js';
import type { SubscriptionRecordBackfillStore } from '../../ports/outbound/transactions/subscriptions/subscription-record-backfill-store.port.js';

/**
 * Gives Team subscriptions settled before the subscription record existed their record, from an
 * authenticated Stripe read: on demand when a details read or a mutation finds none, and in
 * bounded batches from the recovery worker. Stripe is read outside any transaction.
 */
export class SubscriptionRecordBackfill {
  // #region Constructor
  /** Binds the tenant binding, Stripe and the record store. */
  public constructor(
    private readonly bindings: StripeBindingReader,
    private readonly stripe: StripeSubscriptionProvider,
    private readonly store: SubscriptionRecordBackfillStore,
  ) {}
  // #endregion

  // #region Methods
  /** Creates the organization's record when it is missing; `false` when it cannot. */
  public async ensure(organizationId: string): Promise<boolean> {
    const bound = await this.bindings.read(organizationId);
    if (bound === null) return false;
    const subscription = await this.stripe.retrieve(bound.binding.subscriptionId);
    const observed = subscription.observed;
    if (observed === undefined) return false;
    return this.store.insertMissing(organizationId, bound, observed);
  }

  /** Lists missing records for the worker; each one is then ensured in its own tenant scope. */
  public findMissing(after: string | null, limit: number): Promise<readonly string[]> {
    return this.store.findMissing(after, limit);
  }
  // #endregion
}

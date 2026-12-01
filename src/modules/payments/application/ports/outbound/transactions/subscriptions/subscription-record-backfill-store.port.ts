import type { ObservedSubscription } from '../../../../../domain/value-objects/subscriptions/observed-subscription.value-object.js';
import type { StripeBindingSnapshot } from '../../../../models/subscriptions/stripe-binding-snapshot.model.js';

/** Creates the missing records of Team subscriptions settled before records existed. */
export interface SubscriptionRecordBackfillStore {
  // #region Properties
  /**
   * Lists organizations with a Team entitlement and a binding but no record, in organization
   * order after fter, in a system read.
   */
  readonly findMissing: (after: string | null, limit: number) => Promise<readonly string[]>;

  /**
   * Under the entitlement and record locks, creates the record from the Stripe read when the
   * binding is still the one read and no record exists yet, with `subscription.changed.v2`.
   * Returns whether the organization has a record afterwards.
   */
  readonly insertMissing: (
    organizationId: string,
    binding: StripeBindingSnapshot,
    observed: ObservedSubscription,
  ) => Promise<boolean>;
  // #endregion
}

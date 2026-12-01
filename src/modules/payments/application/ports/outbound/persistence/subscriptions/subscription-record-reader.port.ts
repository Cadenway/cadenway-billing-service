import type { BoundSubscription } from '../../../../models/subscriptions/bound-subscription.model.js';

/** Reads the committed subscription of the tenant without locking it. */
export interface SubscriptionRecordReader {
  // #region Properties
  /** Returns `null` when the committed state is inconsistent and cannot be served. */
  readonly read: (organizationId: string) => Promise<BoundSubscription | null>;
  // #endregion
}

import type { CommittedSubscription } from './committed-subscription.model.js';

/** The committed subscription with the Stripe customer bound to the organization. */
export interface BoundSubscription {
  // #region Properties
  /** Committed record and entitlement. */
  readonly committed: CommittedSubscription;

  /** Bound Stripe customer, `null` when the organization never started a paid subscription. */
  readonly customerId: string | null;
  // #endregion
}

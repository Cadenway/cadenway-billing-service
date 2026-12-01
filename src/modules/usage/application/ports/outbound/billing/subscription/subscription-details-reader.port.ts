import type { SubscriptionDetails } from '../../../../models/subscription/subscription-details.model.js';

/** Reads the committed subscription and its Stripe parts from Payments. */
export interface SubscriptionDetailsReader {
  // #region Properties
  /** Returns `null` when the committed state is unavailable. */
  readonly read: (organizationId: string) => Promise<SubscriptionDetails | null>;
  // #endregion
}

import type { SubscriptionDetails } from '../../../../models/subscription/subscription-details.model.js';

/** `BillingSubscriptionDetails`: the Payments details with the seats in use Usage measures. */
export interface GetBillingSubscriptionDetailsOutput extends SubscriptionDetails {
  // #region Properties
  /** Seats in use, the committed seat limit and the billed quantity. */
  readonly seats: {
    readonly used: number;
    readonly limit: number;
    readonly quantity: number | null;
  };
  // #endregion
}

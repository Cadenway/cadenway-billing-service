import type { ObservedSubscription } from './observed-subscription.value-object.js';

/** Evidence for deriving an entitlement from the current Stripe subscription. */
export interface StripeSubscriptionReconciliation {
  // #region Properties
  /** Billing's active binding from a completed and payment-confirmed or trial Checkout. */
  readonly binding: {
    readonly customerId: string;
    readonly subscriptionId: string;
  };

  /** Server settings and the Free allowance supplied by the Plans module. */
  readonly settings: {
    readonly liveMode: boolean;
    readonly teamPriceIds: readonly string[];
    readonly freePlanLimits: { readonly seats: number; readonly storageBytes: number };
    readonly freeReturnEnabled?: boolean;
    /**
     * Smallest Team seat limit: the Free seats until seat decreases are enabled, then one, so
     * the Team limit equals the billed quantity (`BillingSeatAllocation.limit`).
     */
    readonly teamSeatFloor?: number;
  };

  /** A normalized subscription retrieved with Billing's Stripe credentials during reconciliation. */
  readonly subscription: {
    readonly customerId: string;
    readonly subscriptionId: string;
    readonly liveMode: boolean;
    readonly status: string;
    readonly scheduledCancellation: boolean;
    readonly collectionPaused: boolean;
    readonly hasMoreItems: boolean;
    readonly items: readonly { readonly priceId: string; readonly quantity: number | null }[];
    /** The same read with price, period and schedule, for the subscription record. */
    readonly observed?: ObservedSubscription | undefined;
  };
  // #endregion
}

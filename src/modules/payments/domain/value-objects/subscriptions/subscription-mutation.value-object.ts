/**
 * The Stripe change a subscription mutation reservation intends, stored with the reservation so a
 * retry or a recoverer sends the same request (`Subscription mutations` of
 * `openapi/internal/billing-service.yaml`).
 */
export type SubscriptionMutation =
  | {
      /** Raises the quantity now, prorated to the end of the period, and drops a decrease. */
      readonly kind: 'increase-seats';
      readonly subscriptionId: string;
      readonly quantity: number;
      readonly seatsInUse: number;
      readonly releaseScheduleId: string | null;
    }
  | {
      /** Adds or replaces the schedule phase that starts at the renewal with fewer seats. */
      readonly kind: 'schedule-seat-decrease';
      readonly subscriptionId: string;
      readonly scheduleId: string | null;
      readonly priceId: string;
      readonly interval: 'month' | 'year';
      readonly currentQuantity: number;
      readonly requestedQuantity: number;
      readonly quantity: number;
      readonly seatsInUse: number;
      readonly renewalAt: number;
    }
  | {
      /** Removes the schedule phase of a scheduled decrease. */
      readonly kind: 'cancel-seat-decrease';
      readonly subscriptionId: string;
      readonly scheduleId: string;
      readonly seatsInUse: number;
    }
  | {
      /** Ends the subscription at the end of the period, dropping a scheduled decrease. */
      readonly kind: 'schedule-free-return';
      readonly subscriptionId: string;
      readonly releaseScheduleId: string | null;
      readonly effectiveAt: number;
    }
  | {
      /** Removes the scheduled end of the subscription. */
      readonly kind: 'cancel-free-return';
      readonly subscriptionId: string;
    };

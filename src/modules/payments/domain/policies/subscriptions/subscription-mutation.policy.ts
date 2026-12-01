import type { MutationDecision } from '../../value-objects/subscriptions/mutation-decision.value-object.js';
import type { SubscriptionRecord } from '../../value-objects/subscriptions/subscription-record.value-object.js';

/** Seats `updateBillingSeatsInternal` accepts from self-service. */
export const maximumSelfServiceSeats = 10_000;

/** Whether the record holds a paid self-service subscription the owner can change. */
function isAdjustable(record: SubscriptionRecord): boolean {
  return (
    record.plan === 'team' &&
    (record.status === 'active' || record.status === 'trialing') &&
    record.subscriptionId !== null &&
    record.seatQuantity !== null &&
    record.price !== null &&
    record.billingPeriod !== null
  );
}

/**
 * Decides a seat quantity request (`updateBillingSeatsInternal`, `BillingSeatConflict`): above
 * the billed quantity an increase now, below it a decrease scheduled for the renewal as the
 * greater of the request and the seats in use, equal to it the removal of a scheduled decrease.
 * A quantity below one or below the seats in use is refused; so is any change without an active
 * or trialing Team subscription, while a Checkout is pending, and a decrease while the return to
 * Free is scheduled or while seat decreases are not enabled.
 */
export function decideSeatChange(
  record: SubscriptionRecord,
  request: {
    readonly quantity: number;
    readonly seatsInUse: number;
    readonly checkoutPending: boolean;
    readonly decreaseEnabled: boolean;
  },
): MutationDecision {
  const { quantity, seatsInUse } = request;
  if (
    !Number.isSafeInteger(quantity) ||
    quantity < 1 ||
    quantity > maximumSelfServiceSeats ||
    !Number.isSafeInteger(seatsInUse) ||
    seatsInUse < 0
  ) {
    throw new RangeError('A seat request is a whole quantity between 1 and 10,000.');
  }
  if (request.checkoutPending || !isAdjustable(record)) {
    return { kind: 'refuse', code: 'seats-not-adjustable' };
  }
  const { subscriptionId, seatQuantity, price, billingPeriod } = record;
  if (subscriptionId === null || seatQuantity === null || price === null || billingPeriod === null)
    return { kind: 'refuse', code: 'seats-not-adjustable' };
  if (quantity < seatsInUse) {
    return { kind: 'refuse', code: 'seats-below-usage', details: { seatsInUse } };
  }
  if (quantity > seatQuantity) {
    return {
      kind: 'mutate',
      mutation: {
        kind: 'increase-seats',
        subscriptionId,
        quantity,
        seatsInUse,
        releaseScheduleId: record.scheduledSeatChange === null ? null : record.scheduleId,
      },
    };
  }
  if (quantity === seatQuantity) {
    if (record.scheduledSeatChange === null || record.scheduleId === null) {
      return { kind: 'unchanged' };
    }
    return {
      kind: 'mutate',
      mutation: {
        kind: 'cancel-seat-decrease',
        subscriptionId,
        scheduleId: record.scheduleId,
        seatsInUse,
      },
    };
  }
  if (
    record.scheduledPlanChange !== null ||
    !request.decreaseEnabled ||
    (price.interval !== 'month' && price.interval !== 'year')
  ) {
    return { kind: 'refuse', code: 'seats-not-adjustable' };
  }
  const scheduled = Math.max(quantity, seatsInUse);
  const current = record.scheduledSeatChange;
  if (current?.requestedQuantity === quantity && current.quantity === scheduled) {
    return { kind: 'unchanged' };
  }
  return {
    kind: 'mutate',
    mutation: {
      kind: 'schedule-seat-decrease',
      subscriptionId,
      scheduleId: record.scheduleId,
      priceId: price.priceId,
      interval: price.interval,
      currentQuantity: seatQuantity,
      requestedQuantity: quantity,
      quantity: scheduled,
      seatsInUse,
      renewalAt: Math.floor(billingPeriod.end.getTime() / 1000),
    },
  };
}

/**
 * Decides the cancellation of a scheduled decrease (`cancelBillingSeatChangeInternal`): without
 * one nothing changes and the current version is answered.
 */
export function decideSeatChangeCancellation(
  record: SubscriptionRecord,
  seatsInUse: number,
): MutationDecision {
  if (
    record.scheduledSeatChange === null ||
    record.scheduleId === null ||
    record.subscriptionId === null
  ) {
    return { kind: 'unchanged' };
  }
  return {
    kind: 'mutate',
    mutation: {
      kind: 'cancel-seat-decrease',
      subscriptionId: record.subscriptionId,
      scheduleId: record.scheduleId,
      seatsInUse,
    },
  };
}

/**
 * Decides the return to Free at the end of the period (`scheduleBillingPlanChangeInternal`,
 * `BillingPlanChangeConflict`): it needs an active or trialing Team subscription and the enabled
 * return to Free, and usage within the Free limits ("Downgrading is refused above the target plan
 * limits", cw-billing-domain). An already scheduled return changes nothing.
 */
export function decidePlanChange(
  record: SubscriptionRecord,
  request: {
    readonly returnEnabled: boolean;
    readonly seatsInUse: number;
    readonly storageBytesUsed: number;
    readonly freeLimits: { readonly seats: number; readonly storageBytes: number };
  },
): MutationDecision {
  if (!request.returnEnabled || !isAdjustable(record)) {
    return { kind: 'refuse', code: 'plan-change-unavailable' };
  }
  const { subscriptionId, billingPeriod } = record;
  if (subscriptionId === null || billingPeriod === null) {
    return { kind: 'refuse', code: 'plan-change-unavailable' };
  }
  const { seatsInUse, storageBytesUsed, freeLimits } = request;
  if (seatsInUse > freeLimits.seats || storageBytesUsed > freeLimits.storageBytes) {
    return {
      kind: 'refuse',
      code: 'usage-exceeds-plan',
      details: {
        seatsInUse,
        seatLimit: freeLimits.seats,
        storageBytesUsed,
        storageByteLimit: freeLimits.storageBytes,
      },
    };
  }
  if (record.scheduledPlanChange !== null) return { kind: 'unchanged' };
  return {
    kind: 'mutate',
    mutation: {
      kind: 'schedule-free-return',
      subscriptionId,
      releaseScheduleId: record.scheduledSeatChange === null ? null : record.scheduleId,
      effectiveAt: Math.floor(billingPeriod.end.getTime() / 1000),
    },
  };
}

/** Decides the cancellation of a scheduled return to Free (`cancelBillingPlanChangeInternal`). */
export function decidePlanChangeCancellation(record: SubscriptionRecord): MutationDecision {
  if (record.scheduledPlanChange === null || record.subscriptionId === null) {
    return { kind: 'unchanged' };
  }
  return {
    kind: 'mutate',
    mutation: { kind: 'cancel-free-return', subscriptionId: record.subscriptionId },
  };
}

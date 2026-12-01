import type { MutationDecision } from '../../value-objects/subscriptions/mutation-decision.value-object.js';
import type { SubscriptionRecord } from '../../value-objects/subscriptions/subscription-record.value-object.js';

/**
 * Decides the system change that keeps a Team period covered (`Seat coverage` and
 * `updateBillingSeatsInternal` of `openapi/internal/billing-service.yaml`), in this order:
 *
 * 1. After Stripe applied a scheduled decrease at the renewal, the period is set to the greater
 *    of the requested quantity and the active seats, prorated from its start (a raise or a
 *    credit), whatever the schedule phase held.
 * 2. When more seats are in use than billed, the quantity is raised to them, prorated from the
 *    start of the period; no member is removed.
 * 3. While a decrease is pending, its renewal quantity follows the seats in use in both
 *    directions, never below the requested quantity (`seat-decrease-adjusted`).
 *
 * `unchanged` otherwise, including without an active or trialing Team subscription.
 */
export function decideSeatCoverage(
  record: SubscriptionRecord,
  seatsInUse: number,
): MutationDecision {
  if (!Number.isSafeInteger(seatsInUse) || seatsInUse < 0) {
    throw new RangeError('Seats in use are a non-negative whole number.');
  }
  const { subscriptionId, seatQuantity, billingPeriod, price } = record;
  if (
    record.plan !== 'team' ||
    (record.status !== 'active' && record.status !== 'trialing') ||
    subscriptionId === null ||
    seatQuantity === null ||
    billingPeriod === null ||
    price === null
  ) {
    return { kind: 'unchanged' };
  }
  const prorateFrom = Math.floor(billingPeriod.start.getTime() / 1000);
  const floor = record.renewalSeatFloor ?? null;
  if (floor !== null) {
    const quantity = Math.max(floor, seatsInUse, 1);
    return quantity === seatQuantity
      ? { kind: 'unchanged' }
      : {
          kind: 'mutate',
          mutation: {
            kind: 'set-period-seats',
            subscriptionId,
            quantity,
            seatsInUse,
            prorateFrom,
            renewal: true,
          },
        };
  }
  if (seatsInUse > seatQuantity) {
    return {
      kind: 'mutate',
      mutation: {
        kind: 'set-period-seats',
        subscriptionId,
        quantity: seatsInUse,
        seatsInUse,
        prorateFrom,
        renewal: false,
      },
    };
  }
  const scheduled = record.scheduledSeatChange;
  if (
    scheduled !== null &&
    record.scheduleId !== null &&
    (price.interval === 'month' || price.interval === 'year')
  ) {
    const quantity = Math.max(scheduled.requestedQuantity, seatsInUse);
    if (quantity !== scheduled.quantity) {
      return {
        kind: 'mutate',
        mutation: {
          kind: 'adjust-seat-decrease',
          subscriptionId,
          scheduleId: record.scheduleId,
          priceId: price.priceId,
          interval: price.interval,
          currentQuantity: seatQuantity,
          requestedQuantity: scheduled.requestedQuantity,
          quantity,
          seatsInUse,
          renewalAt: Math.floor(billingPeriod.end.getTime() / 1000),
        },
      };
    }
  }
  return { kind: 'unchanged' };
}

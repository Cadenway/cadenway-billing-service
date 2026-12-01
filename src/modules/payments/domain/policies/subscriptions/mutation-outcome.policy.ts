import type { MutationOutcome } from '../../value-objects/subscriptions/mutation-outcome.value-object.js';
import type { ObservedSubscription } from '../../value-objects/subscriptions/observed-subscription.value-object.js';
import type { SubscriptionChange } from '../../value-objects/subscriptions/subscription-change.value-object.js';
import type { SubscriptionMutation } from '../../value-objects/subscriptions/subscription-mutation.value-object.js';
import type { SubscriptionRecord } from '../../value-objects/subscriptions/subscription-record.value-object.js';
import { contractStatus } from './subscription-status.policy.js';

/**
 * Compares a Stripe read with the change a reservation intended (step 3 and the recovery of
 * `Subscription mutations` in `openapi/internal/billing-service.yaml`). The subscription proves a
 * quantity or end-of-period change; the schedule phase starting at the renewal proves a scheduled
 * decrease or its cancellation. When the intended state is present, the next record carries the
 * values Stripe shows, one version later, with the facts the change records.
 */
export function resolveMutationOutcome(
  record: SubscriptionRecord,
  mutation: SubscriptionMutation,
  observed: ObservedSubscription,
): MutationOutcome {
  const status = contractStatus(observed.status);
  const item = observed.item;
  if (
    status === null ||
    item === null ||
    observed.subscriptionId !== mutation.subscriptionId ||
    record.subscriptionId !== mutation.subscriptionId
  ) {
    return { kind: 'absent' };
  }
  const changes: SubscriptionChange[] = [];
  let scheduledSeatChange = record.scheduledSeatChange;
  let scheduledPlanChange = record.scheduledPlanChange;
  let scheduleId = record.scheduleId;
  let renewalSeatFloor = record.renewalSeatFloor ?? null;

  switch (mutation.kind) {
    case 'increase-seats':
      if (item.quantity !== mutation.quantity || observed.renewalPhaseQuantity !== null) {
        return { kind: 'absent' };
      }
      changes.push('seats-increased');
      if (scheduledSeatChange !== null) changes.push('seat-decrease-cancelled');
      scheduledSeatChange = null;
      scheduleId = observed.scheduleId;
      break;
    case 'set-period-seats':
      if (item.quantity !== mutation.quantity) return { kind: 'absent' };
      if (record.seatQuantity !== null && item.quantity > record.seatQuantity) {
        changes.push('seats-increased');
      } else if (record.seatQuantity !== null && item.quantity < record.seatQuantity) {
        changes.push('seats-decreased');
      } else {
        changes.push('reconciled');
      }
      renewalSeatFloor = mutation.renewal ? null : renewalSeatFloor;
      break;
    case 'schedule-seat-decrease':
    case 'adjust-seat-decrease':
      if (
        observed.scheduleId === null ||
        observed.renewalPhaseQuantity !== mutation.quantity ||
        item.quantity !== mutation.currentQuantity
      ) {
        return { kind: 'absent' };
      }
      changes.push(
        mutation.kind === 'adjust-seat-decrease'
          ? 'seat-decrease-adjusted'
          : 'seat-decrease-scheduled',
      );
      scheduleId = observed.scheduleId;
      scheduledSeatChange = {
        requestedQuantity: mutation.requestedQuantity,
        quantity: mutation.quantity,
        effectiveAt: item.periodEnd,
      };
      break;
    case 'cancel-seat-decrease':
      if (observed.renewalPhaseQuantity !== null) return { kind: 'absent' };
      changes.push('seat-decrease-cancelled');
      scheduledSeatChange = null;
      scheduleId = observed.scheduleId;
      break;
    case 'schedule-free-return':
      if (!observed.cancelAtPeriodEnd || observed.renewalPhaseQuantity !== null) {
        return { kind: 'absent' };
      }
      changes.push('plan-change-scheduled');
      if (scheduledSeatChange !== null) changes.push('seat-decrease-cancelled');
      scheduledSeatChange = null;
      scheduleId = observed.scheduleId;
      scheduledPlanChange = { plan: 'free', effectiveAt: item.periodEnd };
      break;
    case 'cancel-free-return':
      if (observed.cancelAtPeriodEnd) return { kind: 'absent' };
      changes.push('plan-change-cancelled');
      scheduledPlanChange = null;
      break;
  }

  if (status !== record.status) changes.push('status-changed');
  if (record.price !== null && record.price.priceId !== item.priceId) changes.push('price-changed');
  const renewed =
    record.billingPeriod !== null &&
    record.billingPeriod.start.getTime() !== item.periodStart.getTime();
  if (renewed) changes.push('renewed');
  // The floor belongs to the renewal it was recorded for: an owner's seat or plan write, or a
  // later period, supersedes it, so it can never undo a later increase.
  if (
    renewed ||
    (mutation.kind !== 'set-period-seats' && mutation.kind !== 'adjust-seat-decrease')
  ) {
    renewalSeatFloor = null;
  }
  const version = record.version + 1;
  if (!Number.isSafeInteger(version))
    throw new RangeError('Subscription record version exhausted.');
  return {
    kind: 'present',
    changes,
    seatQuantityChanged: item.quantity !== record.seatQuantity,
    record: {
      ...record,
      version,
      status,
      price: {
        priceId: item.priceId,
        interval: item.interval,
        unitAmountMinorUnits: item.unitAmountMinorUnits,
        currency: item.currency,
      },
      billingPeriod: { start: item.periodStart, end: item.periodEnd },
      seatQuantity: item.quantity,
      scheduleId,
      scheduledSeatChange,
      scheduledPlanChange,
      renewalSeatFloor,
    },
  };
}

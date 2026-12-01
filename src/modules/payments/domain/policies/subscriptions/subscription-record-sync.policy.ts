import type { ObservedSubscription } from '../../value-objects/subscriptions/observed-subscription.value-object.js';
import type { SubscriptionChange } from '../../value-objects/subscriptions/subscription-change.value-object.js';
import type { SubscriptionRecord } from '../../value-objects/subscriptions/subscription-record.value-object.js';
import { contractStatus } from './subscription-status.policy.js';

/** A record change Billing commits from a Stripe read, with the facts it records. */
export interface RecordSync {
  // #region Properties
  /** Next record, one version later. */
  readonly record: SubscriptionRecord;

  /** Facts of the new version, never empty. */
  readonly changes: readonly SubscriptionChange[];
  // #endregion
}

/**
 * Derives the record a verified Stripe read shows (`components/billing-subscription.yaml`: a
 * change made in Stripe and reconciled from a verified webhook adds one to the version). A
 * canceled subscription returns the record to Free when the entitlement did; a renewal past a
 * scheduled decrease records `seats-decreased`; a schedule that disappeared records
 * `seat-decrease-cancelled`; any other difference that names no fact records `reconciled`.
 * Returns `null` when the record already matches.
 */
export function syncSubscriptionRecord(
  previous: SubscriptionRecord,
  observed: ObservedSubscription,
  entitlementPlan: 'free' | 'team',
): RecordSync | null {
  const changes: SubscriptionChange[] = [];
  let next: SubscriptionRecord;
  if (observed.status === 'canceled') {
    if (entitlementPlan !== 'free' || previous.plan !== 'team') return null;
    next = {
      ...previous,
      plan: 'free',
      status: 'none',
      price: null,
      billingPeriod: null,
      seatQuantity: null,
      scheduleId: null,
      scheduledSeatChange: null,
      scheduledPlanChange: null,
      renewalSeatFloor: null,
    };
    changes.push('plan-changed');
  } else {
    const status = contractStatus(observed.status);
    const item = observed.item;
    if (status === null || item === null || entitlementPlan !== 'team') return null;
    const renewed =
      previous.billingPeriod !== null &&
      previous.billingPeriod.start.getTime() !== item.periodStart.getTime();
    let scheduledSeatChange = previous.scheduledSeatChange;
    // A floor belongs to the renewal it was recorded for: a later period or a seat increase
    // supersedes it.
    let renewalSeatFloor =
      renewed || (previous.seatQuantity !== null && item.quantity > previous.seatQuantity)
        ? null
        : (previous.renewalSeatFloor ?? null);
    if (scheduledSeatChange !== null) {
      if (renewed && item.periodStart.getTime() >= scheduledSeatChange.effectiveAt.getTime()) {
        // Billing sets the new period to max(requested, active seats) once it reads them.
        renewalSeatFloor = scheduledSeatChange.requestedQuantity;
        scheduledSeatChange = null;
      } else if (observed.renewalPhaseQuantity === null) {
        scheduledSeatChange = null;
        changes.push('seat-decrease-cancelled');
      } else if (observed.renewalPhaseQuantity !== scheduledSeatChange.quantity) {
        scheduledSeatChange = {
          ...scheduledSeatChange,
          quantity: Math.max(observed.renewalPhaseQuantity, scheduledSeatChange.requestedQuantity),
        };
        changes.push('seat-decrease-adjusted');
      }
    }
    const scheduledPlanChange = observed.cancelAtPeriodEnd
      ? { plan: 'free' as const, effectiveAt: item.periodEnd }
      : null;
    next = {
      ...previous,
      plan: 'team',
      status,
      price: {
        priceId: item.priceId,
        interval: item.interval,
        unitAmountMinorUnits: item.unitAmountMinorUnits,
        currency: item.currency,
      },
      billingPeriod: { start: item.periodStart, end: item.periodEnd },
      seatQuantity: item.quantity,
      scheduleId: observed.scheduleId,
      scheduledSeatChange,
      scheduledPlanChange,
      renewalSeatFloor,
    };
    if (renewed) changes.push('renewed');
    if (previous.seatQuantity !== null && item.quantity > previous.seatQuantity) {
      changes.push('seats-increased');
    }
    if (previous.seatQuantity !== null && item.quantity < previous.seatQuantity) {
      changes.push('seats-decreased');
    }
    if (status !== previous.status) changes.push('status-changed');
    if (previous.price !== null && previous.price.priceId !== item.priceId) {
      changes.push('price-changed');
    }
    if (previous.scheduledPlanChange === null && scheduledPlanChange !== null) {
      changes.push('plan-change-scheduled');
    }
    if (previous.scheduledPlanChange !== null && scheduledPlanChange === null) {
      changes.push('plan-change-cancelled');
    }
  }
  if (sameRecord(previous, next)) return null;
  if (changes.length === 0) changes.push('reconciled');
  const version = previous.version + 1;
  if (!Number.isSafeInteger(version))
    throw new RangeError('Subscription record version exhausted.');
  return { record: { ...next, version }, changes };
}

/**
 * Starts the record of a paid subscription a Checkout settled (`subscribed`, with the owner who
 * started the Checkout as actor). Returns `null` when the read cannot prove the seat item.
 */
export function subscribedRecord(
  previous: SubscriptionRecord,
  observed: ObservedSubscription,
): RecordSync | null {
  const status = contractStatus(observed.status);
  const item = observed.item;
  if (status === null || item === null) return null;
  const version = previous.version + 1;
  if (!Number.isSafeInteger(version))
    throw new RangeError('Subscription record version exhausted.');
  return {
    changes: ['subscribed'],
    record: {
      ...previous,
      version,
      plan: 'team',
      status,
      subscriptionId: observed.subscriptionId,
      price: {
        priceId: item.priceId,
        interval: item.interval,
        unitAmountMinorUnits: item.unitAmountMinorUnits,
        currency: item.currency,
      },
      billingPeriod: { start: item.periodStart, end: item.periodEnd },
      seatQuantity: item.quantity,
      scheduleId: observed.scheduleId,
      scheduledSeatChange: null,
      scheduledPlanChange: observed.cancelAtPeriodEnd
        ? { plan: 'free', effectiveAt: item.periodEnd }
        : null,
      // A new subscription never inherits the renewal floor of an earlier one.
      renewalSeatFloor: null,
    },
  };
}

/**
 * Starts the record of a Team subscription settled before records existed, from a Stripe read
 * (`reconciled`, Billing system actor). Returns `null` when the read cannot prove the seat item.
 */
export function backfilledRecord(
  empty: SubscriptionRecord,
  observed: ObservedSubscription,
): RecordSync | null {
  const started = subscribedRecord(empty, observed);
  if (started === null) return null;
  const renewal = observed.renewalPhaseQuantity;
  const item = observed.item;
  return {
    changes: ['reconciled'],
    record:
      renewal === null || item === null || renewal >= item.quantity
        ? started.record
        : {
            ...started.record,
            scheduledSeatChange: {
              requestedQuantity: Math.min(renewal, 10_000),
              quantity: renewal,
              effectiveAt: item.periodEnd,
            },
          },
  };
}

/** Compares every member a record version covers. */
function sameRecord(left: SubscriptionRecord, right: SubscriptionRecord): boolean {
  const time = (value: Date | undefined): number | null => value?.getTime() ?? null;
  return (
    left.plan === right.plan &&
    left.status === right.status &&
    left.price?.priceId === right.price?.priceId &&
    left.price?.unitAmountMinorUnits === right.price?.unitAmountMinorUnits &&
    left.price?.interval === right.price?.interval &&
    left.price?.currency === right.price?.currency &&
    time(left.billingPeriod?.start) === time(right.billingPeriod?.start) &&
    time(left.billingPeriod?.end) === time(right.billingPeriod?.end) &&
    left.seatQuantity === right.seatQuantity &&
    left.scheduleId === right.scheduleId &&
    left.scheduledSeatChange?.requestedQuantity === right.scheduledSeatChange?.requestedQuantity &&
    left.scheduledSeatChange?.quantity === right.scheduledSeatChange?.quantity &&
    time(left.scheduledSeatChange?.effectiveAt) === time(right.scheduledSeatChange?.effectiveAt) &&
    time(left.scheduledPlanChange?.effectiveAt) === time(right.scheduledPlanChange?.effectiveAt)
  );
}

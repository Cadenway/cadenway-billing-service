import { describe, expect, it } from 'vitest';

import type { ObservedSubscription } from '../../value-objects/subscriptions/observed-subscription.value-object.js';
import type { SubscriptionRecord } from '../../value-objects/subscriptions/subscription-record.value-object.js';
import { resolveMutationOutcome } from './mutation-outcome.policy.js';
import { subscribedRecord, syncSubscriptionRecord } from './subscription-record-sync.policy.js';

const start = new Date('2026-03-01T00:00:00Z');
const renewal = new Date('2027-03-01T00:00:00Z');
const record: SubscriptionRecord = {
  version: 7,
  plan: 'team',
  status: 'active',
  subscriptionId: 'sub_atelier_nord',
  price: {
    priceId: 'price_team_year',
    interval: 'year',
    unitAmountMinorUnits: 6000,
    currency: 'EUR',
  },
  billingPeriod: { start, end: renewal },
  seatQuantity: 25,
  scheduleId: null,
  scheduledSeatChange: null,
  scheduledPlanChange: null,
};
const observed: ObservedSubscription = {
  subscriptionId: 'sub_atelier_nord',
  status: 'active',
  item: {
    priceId: 'price_team_year',
    interval: 'year',
    unitAmountMinorUnits: 6000,
    currency: 'EUR',
    quantity: 25,
    periodStart: start,
    periodEnd: renewal,
  },
  cancelAtPeriodEnd: false,
  scheduleId: null,
  renewalPhaseQuantity: null,
};

describe('mutation outcome policy', () => {
  it('commits the increase Stripe shows, one version later', () => {
    const outcome = resolveMutationOutcome(
      record,
      {
        kind: 'increase-seats',
        subscriptionId: 'sub_atelier_nord',
        quantity: 27,
        seatsInUse: 18,
        releaseScheduleId: null,
      },
      { ...observed, item: observed.item && { ...observed.item, quantity: 27 } },
    );
    expect(outcome).toMatchObject({
      kind: 'present',
      changes: ['seats-increased'],
      seatQuantityChanged: true,
      record: { version: 8, seatQuantity: 27 },
    });
  });

  it('finds an intended increase absent while Stripe still bills 25 seats', () => {
    expect(
      resolveMutationOutcome(
        record,
        {
          kind: 'increase-seats',
          subscriptionId: 'sub_atelier_nord',
          quantity: 27,
          seatsInUse: 18,
          releaseScheduleId: null,
        },
        observed,
      ),
    ).toEqual({ kind: 'absent' });
  });

  it('proves a scheduled decrease by the schedule phase starting at the renewal', () => {
    const mutation = {
      kind: 'schedule-seat-decrease',
      subscriptionId: 'sub_atelier_nord',
      scheduleId: null,
      priceId: 'price_team_year',
      interval: 'year',
      currentQuantity: 25,
      requestedQuantity: 20,
      quantity: 20,
      seatsInUse: 18,
      renewalAt: renewal.getTime() / 1000,
    } as const;
    expect(resolveMutationOutcome(record, mutation, observed)).toEqual({ kind: 'absent' });
    expect(
      resolveMutationOutcome(record, mutation, {
        ...observed,
        scheduleId: 'sub_sched_atelier',
        renewalPhaseQuantity: 20,
      }),
    ).toMatchObject({
      kind: 'present',
      changes: ['seat-decrease-scheduled'],
      seatQuantityChanged: false,
      record: {
        version: 8,
        scheduleId: 'sub_sched_atelier',
        scheduledSeatChange: { requestedQuantity: 20, quantity: 20, effectiveAt: renewal },
      },
    });
  });

  it('records the dropped decrease with the scheduled return to Free', () => {
    const scheduled: SubscriptionRecord = {
      ...record,
      scheduleId: 'sub_sched_atelier',
      scheduledSeatChange: { requestedQuantity: 20, quantity: 20, effectiveAt: renewal },
    };
    expect(
      resolveMutationOutcome(
        scheduled,
        {
          kind: 'schedule-free-return',
          subscriptionId: 'sub_atelier_nord',
          releaseScheduleId: 'sub_sched_atelier',
          effectiveAt: renewal.getTime() / 1000,
        },
        { ...observed, cancelAtPeriodEnd: true },
      ),
    ).toMatchObject({
      kind: 'present',
      changes: ['plan-change-scheduled', 'seat-decrease-cancelled'],
      record: { scheduledSeatChange: null, scheduledPlanChange: { plan: 'free' } },
    });
  });
});

describe('subscription record sync policy', () => {
  it('changes nothing when Stripe shows the committed record', () => {
    expect(syncSubscriptionRecord(record, observed, 'team')).toBeNull();
  });

  it('records the renewal that applied a scheduled decrease', () => {
    const scheduled: SubscriptionRecord = {
      ...record,
      scheduleId: 'sub_sched_atelier',
      scheduledSeatChange: { requestedQuantity: 20, quantity: 22, effectiveAt: renewal },
    };
    const next = new Date('2028-03-01T00:00:00Z');
    const sync = syncSubscriptionRecord(
      scheduled,
      {
        ...observed,
        item: observed.item && {
          ...observed.item,
          quantity: 22,
          periodStart: renewal,
          periodEnd: next,
        },
      },
      'team',
    );
    expect(sync?.changes).toEqual(['renewed', 'seats-decreased']);
    expect(sync?.record).toMatchObject({ version: 8, seatQuantity: 22, scheduledSeatChange: null });
  });

  it('returns the record to Free once the entitlement did', () => {
    expect(
      syncSubscriptionRecord(record, { ...observed, status: 'canceled', item: null }, 'free'),
    ).toMatchObject({
      changes: ['plan-changed'],
      record: { version: 8, plan: 'free', status: 'none', seatQuantity: null },
    });
  });

  it('starts the record of a settled Checkout', () => {
    expect(
      subscribedRecord(
        { ...record, version: 0, plan: 'free', status: 'none', subscriptionId: null },
        observed,
      ),
    ).toMatchObject({
      changes: ['subscribed'],
      record: { version: 1, plan: 'team', status: 'active', seatQuantity: 25 },
    });
  });
});

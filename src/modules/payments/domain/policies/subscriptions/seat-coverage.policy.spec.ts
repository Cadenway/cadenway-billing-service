import { describe, expect, it } from 'vitest';

import type { ObservedSubscription } from '../../value-objects/subscriptions/observed-subscription.value-object.js';
import type { SubscriptionRecord } from '../../value-objects/subscriptions/subscription-record.value-object.js';
import { resolveMutationOutcome } from './mutation-outcome.policy.js';
import { decideSeatCoverage } from './seat-coverage.policy.js';
import { subscribedRecord, syncSubscriptionRecord } from './subscription-record-sync.policy.js';

const start = new Date('2026-03-01T00:00:00Z');
const renewal = new Date('2027-03-01T00:00:00Z');
const prorateFrom = start.getTime() / 1000;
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
const decreasing: SubscriptionRecord = {
  ...record,
  scheduleId: 'sub_sched_atelier',
  scheduledSeatChange: { requestedQuantity: 18, quantity: 18, effectiveAt: renewal },
};

describe('seat coverage policy', () => {
  it('raises Atelier Nord to the 27 seats in use, prorated from the start of the period', () => {
    expect(decideSeatCoverage(record, 27)).toEqual({
      kind: 'mutate',
      mutation: {
        kind: 'set-period-seats',
        subscriptionId: 'sub_atelier_nord',
        quantity: 27,
        seatsInUse: 27,
        prorateFrom,
        renewal: false,
      },
    });
    expect(decideSeatCoverage(record, 25)).toEqual({ kind: 'unchanged' });
  });

  it('moves a pending decrease with the seats in use, never below the request', () => {
    expect(decideSeatCoverage(decreasing, 20)).toMatchObject({
      kind: 'mutate',
      mutation: { kind: 'adjust-seat-decrease', requestedQuantity: 18, quantity: 20 },
    });
    expect(
      decideSeatCoverage(
        {
          ...decreasing,
          scheduledSeatChange: { requestedQuantity: 18, quantity: 20, effectiveAt: renewal },
        },
        12,
      ),
    ).toMatchObject({ mutation: { kind: 'adjust-seat-decrease', quantity: 18 } });
    expect(decideSeatCoverage(decreasing, 18)).toEqual({ kind: 'unchanged' });
  });

  it('sets the renewed period to the greater of the request and the active seats, both ways', () => {
    const renewed: SubscriptionRecord = { ...record, seatQuantity: 18, renewalSeatFloor: 18 };
    expect(decideSeatCoverage(renewed, 22)).toMatchObject({
      mutation: { kind: 'set-period-seats', quantity: 22, renewal: true },
    });
    expect(decideSeatCoverage({ ...renewed, seatQuantity: 24 }, 20)).toMatchObject({
      mutation: { kind: 'set-period-seats', quantity: 20, renewal: true },
    });
    expect(decideSeatCoverage(renewed, 12)).toEqual({ kind: 'unchanged' });
  });

  it('leaves a subscription that is not active or trialing alone', () => {
    expect(decideSeatCoverage({ ...record, status: 'past-due' }, 40)).toEqual({
      kind: 'unchanged',
    });
  });

  it('keeps the requested quantity as floor when Stripe applies the decrease at the renewal', () => {
    const next = new Date('2028-03-01T00:00:00Z');
    const observed: ObservedSubscription = {
      subscriptionId: 'sub_atelier_nord',
      status: 'active',
      item: {
        priceId: 'price_team_year',
        interval: 'year',
        unitAmountMinorUnits: 6000,
        currency: 'EUR',
        quantity: 18,
        periodStart: renewal,
        periodEnd: next,
      },
      cancelAtPeriodEnd: false,
      scheduleId: null,
      renewalPhaseQuantity: null,
    };
    const sync = syncSubscriptionRecord(decreasing, observed, 'team');
    expect(sync?.record.renewalSeatFloor).toBe(18);

    const renewed = sync?.record ?? record;
    const decision = decideSeatCoverage(renewed, 21);
    if (decision.kind !== 'mutate') throw new Error('Expected a renewal raise.');
    const outcome = resolveMutationOutcome(renewed, decision.mutation, {
      ...observed,
      item: observed.item && { ...observed.item, quantity: 21 },
    });
    expect(outcome).toMatchObject({
      kind: 'present',
      changes: ['seats-increased'],
      seatQuantityChanged: true,
      record: { seatQuantity: 21, renewalSeatFloor: null },
    });
  });

  it('never lowers an owner increase made after the renewal floor was recorded', () => {
    const renewed: SubscriptionRecord = { ...record, seatQuantity: 18, renewalSeatFloor: 18 };
    const increase = {
      kind: 'increase-seats',
      subscriptionId: 'sub_atelier_nord',
      quantity: 30,
      seatsInUse: 12,
      releaseScheduleId: null,
    } as const;
    const outcome = resolveMutationOutcome(renewed, increase, {
      subscriptionId: 'sub_atelier_nord',
      status: 'active',
      item: {
        priceId: 'price_team_year',
        interval: 'year',
        unitAmountMinorUnits: 6000,
        currency: 'EUR',
        quantity: 30,
        periodStart: start,
        periodEnd: renewal,
      },
      cancelAtPeriodEnd: false,
      scheduleId: null,
      renewalPhaseQuantity: null,
    });
    if (outcome.kind !== 'present') throw new Error('Expected the increase to be present.');
    expect(outcome.record.renewalSeatFloor).toBeNull();
    expect(decideSeatCoverage(outcome.record, 12)).toEqual({ kind: 'unchanged' });
  });

  it('drops the floor when Stripe raises the seats, renews again or ends the subscription', () => {
    const renewed: SubscriptionRecord = { ...record, seatQuantity: 18, renewalSeatFloor: 18 };
    const observed: ObservedSubscription = {
      subscriptionId: 'sub_atelier_nord',
      status: 'active',
      item: {
        priceId: 'price_team_year',
        interval: 'year',
        unitAmountMinorUnits: 6000,
        currency: 'EUR',
        quantity: 22,
        periodStart: start,
        periodEnd: renewal,
      },
      cancelAtPeriodEnd: false,
      scheduleId: null,
      renewalPhaseQuantity: null,
    };
    expect(syncSubscriptionRecord(renewed, observed, 'team')?.record.renewalSeatFloor).toBeNull();
    const later = new Date('2028-03-01T00:00:00Z');
    expect(
      syncSubscriptionRecord(
        renewed,
        {
          ...observed,
          item: observed.item && {
            ...observed.item,
            quantity: 18,
            periodStart: renewal,
            periodEnd: later,
          },
        },
        'team',
      )?.record.renewalSeatFloor,
    ).toBeNull();
    const ended = syncSubscriptionRecord(
      renewed,
      { ...observed, status: 'canceled', item: null },
      'free',
    );
    expect(ended?.record.renewalSeatFloor).toBeNull();
    expect(
      subscribedRecord(ended?.record ?? renewed, observed)?.record.renewalSeatFloor,
    ).toBeNull();
  });
});

import { describe, expect, it } from 'vitest';

import type { SubscriptionRecord } from '../../value-objects/subscriptions/subscription-record.value-object.js';
import {
  decidePlanChange,
  decidePlanChangeCancellation,
  decideSeatChange,
  decideSeatChangeCancellation,
} from './subscription-mutation.policy.js';

const renewal = new Date('2027-03-01T00:00:00Z');
const atelierNord: SubscriptionRecord = {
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
  billingPeriod: { start: new Date('2026-03-01T00:00:00Z'), end: renewal },
  seatQuantity: 25,
  scheduleId: null,
  scheduledSeatChange: null,
  scheduledPlanChange: null,
};
const request = { seatsInUse: 18, checkoutPending: false, decreaseEnabled: true };

describe('seat change policy', () => {
  it('increases Atelier Nord from 25 to 27 seats now', () => {
    expect(decideSeatChange(atelierNord, { ...request, quantity: 27 })).toEqual({
      kind: 'mutate',
      mutation: {
        kind: 'increase-seats',
        subscriptionId: 'sub_atelier_nord',
        quantity: 27,
        seatsInUse: 18,
        releaseScheduleId: null,
      },
    });
  });

  it('schedules a decrease to 20 seats for the renewal', () => {
    expect(decideSeatChange(atelierNord, { ...request, quantity: 20 })).toEqual({
      kind: 'mutate',
      mutation: {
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
      },
    });
  });

  it('refuses 16 seats while 18 are in use', () => {
    expect(decideSeatChange(atelierNord, { ...request, quantity: 16 })).toEqual({
      kind: 'refuse',
      code: 'seats-below-usage',
      details: { seatsInUse: 18 },
    });
  });

  it('cancels a scheduled decrease when the owner keeps the current quantity', () => {
    const scheduled: SubscriptionRecord = {
      ...atelierNord,
      scheduleId: 'sub_sched_atelier',
      scheduledSeatChange: { requestedQuantity: 20, quantity: 20, effectiveAt: renewal },
    };
    expect(decideSeatChange(scheduled, { ...request, quantity: 25 })).toMatchObject({
      kind: 'mutate',
      mutation: { kind: 'cancel-seat-decrease', scheduleId: 'sub_sched_atelier' },
    });
    expect(decideSeatChange(atelierNord, { ...request, quantity: 25 })).toEqual({
      kind: 'unchanged',
    });
    expect(decideSeatChange(scheduled, { ...request, quantity: 30 })).toMatchObject({
      mutation: { kind: 'increase-seats', releaseScheduleId: 'sub_sched_atelier' },
    });
  });

  it('refuses seats without an active Team subscription, during a Checkout or a return to Free', () => {
    const refused = { kind: 'refuse', code: 'seats-not-adjustable' };
    expect(
      decideSeatChange({ ...atelierNord, plan: 'free' }, { ...request, quantity: 27 }),
    ).toEqual(refused);
    expect(
      decideSeatChange({ ...atelierNord, status: 'past-due' }, { ...request, quantity: 27 }),
    ).toEqual(refused);
    expect(
      decideSeatChange(atelierNord, { ...request, checkoutPending: true, quantity: 27 }),
    ).toEqual(refused);
    expect(
      decideSeatChange(
        { ...atelierNord, scheduledPlanChange: { plan: 'free', effectiveAt: renewal } },
        { ...request, quantity: 20 },
      ),
    ).toEqual(refused);
    expect(
      decideSeatChange(atelierNord, { ...request, decreaseEnabled: false, quantity: 20 }),
    ).toEqual(refused);
  });

  it('cancels only an existing scheduled decrease', () => {
    expect(decideSeatChangeCancellation(atelierNord, 18)).toEqual({ kind: 'unchanged' });
  });
});

describe('plan change policy', () => {
  const free = { seats: 10, storageBytes: 5_000_000_000 };

  it('refuses the return to Free with 18 members and 10.4 GB', () => {
    expect(
      decidePlanChange(atelierNord, {
        returnEnabled: true,
        seatsInUse: 18,
        storageBytesUsed: 10_400_000_000,
        freeLimits: free,
      }),
    ).toEqual({
      kind: 'refuse',
      code: 'usage-exceeds-plan',
      details: {
        seatsInUse: 18,
        seatLimit: 10,
        storageBytesUsed: 10_400_000_000,
        storageByteLimit: 5_000_000_000,
      },
    });
  });

  it('schedules the return to Free at the renewal, dropping a scheduled decrease', () => {
    expect(
      decidePlanChange(
        {
          ...atelierNord,
          scheduleId: 'sub_sched_atelier',
          scheduledSeatChange: { requestedQuantity: 20, quantity: 20, effectiveAt: renewal },
        },
        { returnEnabled: true, seatsInUse: 8, storageBytesUsed: 1, freeLimits: free },
      ),
    ).toEqual({
      kind: 'mutate',
      mutation: {
        kind: 'schedule-free-return',
        subscriptionId: 'sub_atelier_nord',
        releaseScheduleId: 'sub_sched_atelier',
        effectiveAt: renewal.getTime() / 1000,
      },
    });
  });

  it('refuses the return to Free while it is not enabled', () => {
    expect(
      decidePlanChange(atelierNord, {
        returnEnabled: false,
        seatsInUse: 1,
        storageBytesUsed: 0,
        freeLimits: free,
      }),
    ).toEqual({ kind: 'refuse', code: 'plan-change-unavailable' });
  });

  it('cancels only a scheduled return to Free', () => {
    expect(decidePlanChangeCancellation(atelierNord)).toEqual({ kind: 'unchanged' });
    expect(
      decidePlanChangeCancellation({
        ...atelierNord,
        scheduledPlanChange: { plan: 'free', effectiveAt: renewal },
      }),
    ).toEqual({
      kind: 'mutate',
      mutation: { kind: 'cancel-free-return', subscriptionId: 'sub_atelier_nord' },
    });
  });
});

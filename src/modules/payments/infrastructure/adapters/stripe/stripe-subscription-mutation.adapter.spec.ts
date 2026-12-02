import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createStripeSubscriptionCancellationProvider,
  createStripeSubscriptionMutationProvider,
} from './stripe-subscription-mutation.adapter.js';

const sdk = vi.hoisted(() => {
  class StripeError extends Error {
    // #region Properties
    /** HTTP status Stripe answered. */
    public readonly statusCode: number | undefined;
    // #endregion

    // #region Constructor
    /** Builds a synthetic Stripe error with its status. */
    public constructor(statusCode?: number) {
      super('synthetic Stripe error');
      this.statusCode = statusCode;
    }
    // #endregion
  }
  return {
    StripeError,
    configure: vi.fn<(options: unknown) => void>(),
    retrieve: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    update: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    cancel: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    release: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    createSchedule: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    retrieveSchedule: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
    updateSchedule: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  };
});

vi.mock('stripe', () => {
  class FakeStripe {
    // #region Properties
    /** Exposes the subscription operations of this adapter. */
    public readonly subscriptions = {
      retrieve: sdk.retrieve,
      update: sdk.update,
      cancel: sdk.cancel,
    };

    /** Exposes the schedule operations of this adapter. */
    public readonly subscriptionSchedules = {
      release: sdk.release,
      create: sdk.createSchedule,
      retrieve: sdk.retrieveSchedule,
      update: sdk.updateSchedule,
    };

    /** Mirrors the SDK error classes. */
    public static readonly errors = { StripeError: sdk.StripeError };
    // #endregion

    // #region Constructor
    /** Records transport policies without retaining the credential. */
    public constructor(_credential: string, options: unknown) {
      sdk.configure(options);
    }
    // #endregion

    // #region Methods
    /** Supplies a transport that is never used by the mocked operations. */
    public static createNodeHttpClient(): unknown {
      return { getClientName: () => 'node', makeRequest: vi.fn() };
    }
    // #endregion
  }
  return { default: FakeStripe };
});

const now = Date.parse('2026-11-23T09:12:00Z');
const periodStart = Date.parse('2026-03-01T00:00:00Z') / 1000;
const renewal = Date.parse('2027-03-01T00:00:00Z') / 1000;
const deadline = new Date(now + 180_000);
const item = {
  id: 'si_atelier',
  quantity: 25,
  current_period_start: periodStart,
  current_period_end: renewal,
  price: {
    id: 'price_team_year',
    currency: 'eur',
    unit_amount: 6000,
    recurring: { interval: 'year' },
  },
};
const subscription = {
  object: 'subscription',
  id: 'sub_atelier_nord',
  livemode: false,
  status: 'active',
  cancel_at_period_end: false,
  schedule: null,
  items: { has_more: false, data: [item] },
};

function provider() {
  return createStripeSubscriptionMutationProvider(
    'fixture-credential-placeholder',
    false,
    () => now,
  );
}

describe('Stripe subscription mutation provider', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('raises the quantity with immediate prorations under a step of the provider key', async () => {
    sdk.retrieve.mockResolvedValue(subscription);
    sdk.update.mockResolvedValue({});

    await expect(
      provider().apply({
        mutation: {
          kind: 'increase-seats',
          subscriptionId: 'sub_atelier_nord',
          quantity: 27,
          seatsInUse: 18,
          releaseScheduleId: null,
        },
        providerKey: 'billing_request',
        deadline,
      }),
    ).resolves.toBe('applied');
    expect(sdk.update).toHaveBeenCalledExactlyOnceWith(
      'sub_atelier_nord',
      { items: [{ id: 'si_atelier', quantity: 27 }], proration_behavior: 'always_invoice' },
      { idempotencyKey: 'billing_request:quantity' },
    );
    expect(sdk.configure).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 30_000, maxNetworkRetries: 0 }),
    );
  });

  it('covers the seats in use with prorations from the start of the period', async () => {
    sdk.retrieve.mockResolvedValue(subscription);
    sdk.update.mockResolvedValue({});

    await expect(
      provider().apply({
        mutation: {
          kind: 'set-period-seats',
          subscriptionId: 'sub_atelier_nord',
          quantity: 27,
          seatsInUse: 27,
          prorateFrom: periodStart,
          renewal: false,
        },
        providerKey: 'billing_system_reservation',
        deadline,
      }),
    ).resolves.toBe('applied');
    expect(sdk.update).toHaveBeenCalledExactlyOnceWith(
      'sub_atelier_nord',
      {
        items: [{ id: 'si_atelier', quantity: 27 }],
        proration_behavior: 'always_invoice',
        proration_date: periodStart,
      },
      { idempotencyKey: 'billing_system_reservation:period-seats' },
    );
  });

  it('separates a definite refusal from an uncertain outcome', async () => {
    const mutation = { kind: 'cancel-free-return', subscriptionId: 'sub_atelier_nord' } as const;
    sdk.update.mockRejectedValueOnce(new sdk.StripeError(400));
    await expect(
      provider().apply({ mutation, providerKey: 'billing_request', deadline }),
    ).resolves.toBe('refused');
    sdk.update.mockRejectedValueOnce(new sdk.StripeError(500));
    await expect(
      provider().apply({ mutation, providerKey: 'billing_request', deadline }),
    ).resolves.toBe('uncertain');
    sdk.update.mockRejectedValueOnce(new sdk.StripeError(409));
    await expect(
      provider().apply({ mutation, providerKey: 'billing_request', deadline }),
    ).resolves.toBe('uncertain');
  });

  it('starts no Stripe call once the lease is too close to its end', async () => {
    await expect(
      provider().apply({
        mutation: { kind: 'cancel-free-return', subscriptionId: 'sub_atelier_nord' },
        providerKey: 'billing_request',
        deadline: new Date(now + 20_000),
      }),
    ).resolves.toBe('uncertain');
    expect(sdk.update).not.toHaveBeenCalled();
  });

  it('schedules the decrease as a phase starting at the renewal without proration', async () => {
    const schedule = {
      object: 'subscription_schedule',
      id: 'sub_sched_atelier',
      status: 'active',
      phases: [
        {
          start_date: periodStart,
          end_date: renewal,
          items: [{ price: 'price_team_year', quantity: 25 }],
        },
      ],
    };
    sdk.createSchedule.mockResolvedValue(schedule);
    sdk.retrieveSchedule.mockResolvedValue(schedule);
    sdk.updateSchedule.mockResolvedValue(schedule);

    await expect(
      provider().apply({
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
          renewalAt: renewal,
        },
        providerKey: 'billing_request',
        deadline,
      }),
    ).resolves.toBe('applied');
    expect(sdk.createSchedule).toHaveBeenCalledWith(
      { from_subscription: 'sub_atelier_nord' },
      { idempotencyKey: 'billing_request:schedule' },
    );
    expect(sdk.updateSchedule).toHaveBeenCalledWith(
      'sub_sched_atelier',
      {
        end_behavior: 'release',
        phases: [
          {
            items: [{ price: 'price_team_year', quantity: 25 }],
            start_date: periodStart,
            end_date: renewal,
            proration_behavior: 'none',
          },
          {
            items: [{ price: 'price_team_year', quantity: 20 }],
            duration: { interval: 'year', interval_count: 1 },
            proration_behavior: 'none',
          },
        ],
      },
      { idempotencyKey: 'billing_request:phases' },
    );
  });

  it('reads the quantity of the schedule phase starting at the renewal', async () => {
    sdk.retrieve.mockResolvedValue({
      ...subscription,
      schedule: {
        object: 'subscription_schedule',
        id: 'sub_sched_atelier',
        status: 'active',
        phases: [
          {
            start_date: periodStart,
            end_date: renewal,
            items: [{ price: 'price_team_year', quantity: 25 }],
          },
          {
            start_date: renewal,
            end_date: null,
            items: [{ price: 'price_team_year', quantity: 20 }],
          },
        ],
      },
    });

    await expect(provider().observe('sub_atelier_nord', deadline)).resolves.toEqual({
      subscriptionId: 'sub_atelier_nord',
      status: 'active',
      item: {
        priceId: 'price_team_year',
        interval: 'year',
        unitAmountMinorUnits: 6000,
        currency: 'EUR',
        quantity: 25,
        periodStart: new Date(periodStart * 1000),
        periodEnd: new Date(renewal * 1000),
      },
      cancelAtPeriodEnd: false,
      scheduleId: 'sub_sched_atelier',
      renewalPhaseQuantity: 20,
    });
    expect(sdk.retrieve).toHaveBeenCalledWith('sub_atelier_nord', { expand: ['schedule'] });
  });
});

describe('Stripe subscription cancellation provider', () => {
  const cancellation = () =>
    createStripeSubscriptionCancellationProvider(
      'fixture-credential-placeholder',
      false,
      () => now,
    );

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('cancels at once without proration or final invoice under the key of the deletion', async () => {
    sdk.cancel.mockResolvedValue({ ...subscription, status: 'canceled' });

    await expect(
      cancellation().cancel({
        subscriptionId: 'sub_atelier_nord',
        providerKey: 'billing_deletion_019b7a10-2b3c-7d4e-8f5a-6b7c8d9e0f23',
        deadline,
      }),
    ).resolves.toBe('applied');
    expect(sdk.cancel).toHaveBeenCalledExactlyOnceWith(
      'sub_atelier_nord',
      { prorate: false, invoice_now: false },
      { idempotencyKey: 'billing_deletion_019b7a10-2b3c-7d4e-8f5a-6b7c8d9e0f23:cancel-now' },
    );
    expect(sdk.configure).toHaveBeenCalledWith(
      expect.objectContaining({ timeout: 30_000, maxNetworkRetries: 0 }),
    );
  });

  it('separates the refusal of an ended subscription from an uncertain outcome', async () => {
    const input = {
      subscriptionId: 'sub_atelier_nord',
      providerKey: 'billing_deletion_key',
      deadline,
    };
    sdk.cancel.mockRejectedValueOnce(new sdk.StripeError(400));
    await expect(cancellation().cancel(input)).resolves.toBe('refused');
    sdk.cancel.mockRejectedValueOnce(new sdk.StripeError(500));
    await expect(cancellation().cancel(input)).resolves.toBe('uncertain');
    await expect(
      cancellation().cancel({ ...input, deadline: new Date(now + 20_000) }),
    ).resolves.toBe('uncertain');
    expect(sdk.cancel).toHaveBeenCalledTimes(2);
  });

  it('reads the status of a subscription of the configured mode only', async () => {
    sdk.retrieve.mockResolvedValueOnce({ ...subscription, status: 'canceled' });
    await expect(cancellation().readStatus('sub_atelier_nord', deadline)).resolves.toBe('canceled');
    sdk.retrieve.mockResolvedValueOnce({ ...subscription, livemode: true });
    await expect(cancellation().readStatus('sub_atelier_nord', deadline)).rejects.toThrow();
  });
});

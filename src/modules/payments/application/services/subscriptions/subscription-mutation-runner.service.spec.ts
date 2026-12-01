import { describe, expect, it, vi } from 'vitest';

import type { ObservedSubscription } from '../../../domain/value-objects/subscriptions/observed-subscription.value-object.js';
import type { SubscriptionRecord } from '../../../domain/value-objects/subscriptions/subscription-record.value-object.js';
import type { MutationClaim } from '../../models/subscriptions/mutation-claim.model.js';
import type { MutationResponse } from '../../models/subscriptions/mutation-response.model.js';
import type { SubscriptionMutationProvider } from '../../ports/outbound/providers/subscriptions/subscription-mutation-provider.port.js';
import type { SubscriptionMutationUnitOfWork } from '../../ports/outbound/transactions/subscriptions/subscription-mutation-unit-of-work.port.js';
import { SubscriptionMutationRunner } from './subscription-mutation-runner.service.js';

const now = new Date('2026-11-23T09:12:00Z');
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
  billingPeriod: { start: new Date('2026-03-01T00:00:00Z'), end: renewal },
  seatQuantity: 25,
  scheduleId: null,
  scheduledSeatChange: null,
  scheduledPlanChange: null,
};
const entitlement = {
  plan: 'team',
  seatLimit: 25,
  storageByteLimit: 100_000_000_000,
  version: 3,
} as const;
const claim: MutationClaim = {
  organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
  reservationId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d70',
  generation: 1,
  operation: 'update-seats',
  requestId: '019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71',
  actorId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30',
  providerKey: 'billing_019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71',
  mutation: {
    kind: 'increase-seats',
    subscriptionId: 'sub_atelier_nord',
    quantity: 27,
    seatsInUse: 18,
    releaseScheduleId: null,
  },
  createdAt: now,
  leaseExpiresAt: new Date(now.getTime() + 180_000),
  state: { record, entitlement },
};
const increased: ObservedSubscription = {
  subscriptionId: 'sub_atelier_nord',
  status: 'active',
  item: {
    priceId: 'price_team_year',
    interval: 'year',
    unitAmountMinorUnits: 6000,
    currency: 'EUR',
    quantity: 27,
    periodStart: new Date('2026-03-01T00:00:00Z'),
    periodEnd: renewal,
  },
  cancelAtPeriodEnd: false,
  scheduleId: null,
  renewalPhaseQuantity: null,
};
const request = {
  organizationId: claim.organizationId,
  actorId: claim.actorId ?? '',
  operation: 'update-seats',
  idempotencyKey: 'seats-27',
  body: '{"quantity":27}',
  ifMatch: 7,
} as const;

function store(
  overrides: Partial<SubscriptionMutationUnitOfWork> = {},
): SubscriptionMutationUnitOfWork {
  return {
    resume: vi.fn().mockResolvedValue({ status: 'new' }),
    reserve: vi.fn().mockResolvedValue({ status: 'claimed', claim }),
    reserveSystem: vi.fn().mockResolvedValue({ status: 'claimed', claim }),
    commit: vi.fn<SubscriptionMutationUnitOfWork['commit']>((_claim, outcome, respond) =>
      Promise.resolve(
        respond({ record: outcome.record, entitlement: { ...entitlement, seatLimit: 27 } }),
      ),
    ),
    resolve: vi.fn().mockResolvedValue(true),
    findExpired: vi.fn().mockResolvedValue([]),
    recover: vi.fn().mockResolvedValue(claim),
    ...overrides,
  };
}

function stripe(
  apply: Awaited<ReturnType<SubscriptionMutationProvider['apply']>>,
  observed: ObservedSubscription = increased,
): SubscriptionMutationProvider {
  return { apply: vi.fn().mockResolvedValue(apply), observe: vi.fn().mockResolvedValue(observed) };
}

const unavailable: MutationResponse = { kind: 'problem', status: 503, code: 'billing.unavailable' };

describe('SubscriptionMutationRunner', () => {
  const run = (runner: SubscriptionMutationRunner) =>
    runner.run(
      request,
      () => Promise.resolve(18),
      () => ({ kind: 'unchanged' }),
      (seats) => seats,
    );

  it('commits the seats Stripe applied with the provider key of the idempotency record', async () => {
    const work = store();
    const provider = stripe('applied');
    const result = await run(new SubscriptionMutationRunner(work, provider, () => now));

    expect(provider.apply).toHaveBeenCalledWith({
      mutation: claim.mutation,
      providerKey: 'billing_019a7005-6f7a-7b8c-9d0e-1f2a3b4c5d71',
      deadline: claim.leaseExpiresAt,
    });
    expect(result).toEqual({
      status: 'response',
      response: {
        kind: 'ok',
        status: 200,
        version: 8,
        body: {
          version: 8,
          seats: { used: 18, limit: 27, quantity: 27 },
          scheduledSeatChange: null,
        },
      },
    });
  });

  it('keeps the reservation and answers 503 when the Stripe outcome is uncertain', async () => {
    const work = store();
    const result = await run(new SubscriptionMutationRunner(work, stripe('uncertain'), () => now));

    expect(result).toEqual({ status: 'response', response: unavailable });
    expect(work.resolve).not.toHaveBeenCalled();
    expect(work.commit).not.toHaveBeenCalled();
  });

  it('resolves the reservation without change after a definite Stripe refusal', async () => {
    const work = store();
    const unchanged = {
      ...increased,
      item: increased.item && { ...increased.item, quantity: 25 },
    };
    await run(new SubscriptionMutationRunner(work, stripe('refused', unchanged), () => now));

    expect(work.resolve).toHaveBeenCalledWith(claim, unavailable);
    expect(work.commit).not.toHaveBeenCalled();
  });

  it('commits the released decrease when the quantity update is refused afterwards', async () => {
    const scheduled: MutationClaim = {
      ...claim,
      mutation: {
        kind: 'increase-seats',
        subscriptionId: 'sub_atelier_nord',
        quantity: 27,
        seatsInUse: 18,
        releaseScheduleId: 'sub_sched_atelier',
      },
      state: {
        record: {
          ...record,
          scheduleId: 'sub_sched_atelier',
          scheduledSeatChange: { requestedQuantity: 20, quantity: 20, effectiveAt: renewal },
        },
        entitlement,
      },
    };
    const work = store({
      reserve: vi.fn().mockResolvedValue({ status: 'claimed', claim: scheduled }),
    });
    const released = {
      ...increased,
      item: increased.item && { ...increased.item, quantity: 25 },
    };
    const provider = stripe('refused', released);

    await expect(run(new SubscriptionMutationRunner(work, provider, () => now))).resolves.toEqual({
      status: 'response',
      response: unavailable,
    });
    expect(provider.observe).toHaveBeenCalledOnce();
    expect(work.resolve).toHaveBeenCalledWith(scheduled, unavailable, {
      changes: ['seat-decrease-cancelled'],
      record: expect.objectContaining({
        version: 8,
        scheduleId: null,
        scheduledSeatChange: null,
        seatQuantity: 25,
      }) as unknown,
    });
  });

  it('creates the missing record of an earlier Team customer from Stripe, then reserves', async () => {
    const work = store({
      reserve: vi
        .fn()
        .mockResolvedValueOnce({ status: 'unavailable' })
        .mockResolvedValueOnce({ status: 'claimed', claim }),
    });
    const ensure = vi.fn().mockResolvedValue(true);
    const result = await run(
      new SubscriptionMutationRunner(work, stripe('applied'), () => now, { ensure }),
    );

    expect(ensure).toHaveBeenCalledExactlyOnceWith(claim.organizationId);
    expect(work.reserve).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({ status: 'response', response: { kind: 'ok', version: 8 } });
  });

  it('runs seat coverage as a system change and leaves a held record to its holder', async () => {
    const work = store();
    const runner = new SubscriptionMutationRunner(work, stripe('applied'), () => now);
    const decide = vi.fn();

    await expect(runner.runSystem(claim.organizationId, decide)).resolves.toBe('applied');
    expect(work.reserveSystem).toHaveBeenCalledWith(claim.organizationId, decide);

    vi.mocked(work.reserveSystem).mockResolvedValue({ status: 'change-in-progress' });
    await expect(runner.runSystem(claim.organizationId, decide)).resolves.toBe('deferred');
    vi.mocked(work.reserveSystem).mockResolvedValue({ status: 'unchanged' });
    await expect(runner.runSystem(claim.organizationId, decide)).resolves.toBe('unchanged');
  });

  it('keeps a refused partial change reserved when Stripe cannot be read back', async () => {
    const work = store();
    const provider = stripe('refused');
    vi.mocked(provider.observe).mockRejectedValue(new Error('timeout'));
    await run(new SubscriptionMutationRunner(work, provider, () => now));

    expect(work.resolve).not.toHaveBeenCalled();
  });

  it('never resends past the idempotency window and commits only what Stripe shows', async () => {
    const later = () => new Date(now.getTime() + 25 * 60 * 60 * 1_000);
    const applied = stripe('applied');
    const work = store();
    await new SubscriptionMutationRunner(work, applied, later).recover(
      claim.organizationId,
      claim.reservationId,
    );
    expect(applied.apply).not.toHaveBeenCalled();
    expect(work.commit).toHaveBeenCalledOnce();

    const absent = stripe('applied', {
      ...increased,
      item: increased.item && { ...increased.item, quantity: 25 },
    });
    const failed = store();
    await expect(
      new SubscriptionMutationRunner(failed, absent, later).recover(
        claim.organizationId,
        claim.reservationId,
      ),
    ).resolves.toEqual(unavailable);
    expect(failed.resolve).toHaveBeenCalledWith(claim, unavailable);
  });

  it('keeps an applied change that Stripe does not show yet inside the window', async () => {
    const work = store();
    const provider = stripe('applied', {
      ...increased,
      item: increased.item && { ...increased.item, quantity: 25 },
    });
    await run(new SubscriptionMutationRunner(work, provider, () => now));

    expect(work.resolve).not.toHaveBeenCalled();
    expect(work.commit).not.toHaveBeenCalled();
  });

  it('replays a stored answer without reading Organization or calling Stripe', async () => {
    const stored: MutationResponse = { kind: 'ok', status: 204, version: 8, body: null };
    const work = store({
      resume: vi.fn().mockResolvedValue({ status: 'replay', response: stored }),
    });
    const provider = stripe('applied');
    const prepare = vi.fn();
    const result = await new SubscriptionMutationRunner(work, provider, () => now).run(
      request,
      prepare,
      () => ({ kind: 'unchanged' }),
      () => 0,
    );

    expect(result).toEqual({ status: 'response', response: stored });
    expect(prepare).not.toHaveBeenCalled();
    expect(provider.apply).not.toHaveBeenCalled();
  });

  it('answers 503 when the fenced commit lost the reservation', async () => {
    const work = store({ commit: vi.fn().mockResolvedValue(null) });
    await expect(
      run(new SubscriptionMutationRunner(work, stripe('applied'), () => now)),
    ).resolves.toEqual({
      status: 'response',
      response: unavailable,
    });
  });
});

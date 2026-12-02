import { assertNoActiveTransaction } from '@cadenway/nest-common/database';
import Stripe from 'stripe';
import { z } from 'zod';

import type { SubscriptionCancellationProvider } from '../../../application/ports/outbound/providers/subscriptions/subscription-cancellation-provider.port.js';
import type { SubscriptionMutationProvider } from '../../../application/ports/outbound/providers/subscriptions/subscription-mutation-provider.port.js';
import type { ObservedSubscription } from '../../../domain/value-objects/subscriptions/observed-subscription.value-object.js';
import type { SubscriptionMutation } from '../../../domain/value-objects/subscriptions/subscription-mutation.value-object.js';

/** Client timeout of every Stripe call made under a reservation, strictly shorter than its lease. */
export const mutationTimeoutMs = 30_000;

/** A holder starts no Stripe call with less than this before its lease ends. */
const minimumLeaseLeftMs = mutationTimeoutMs + 5_000;

const subscriptionIdPattern = /^sub_[A-Za-z0-9_]{1,250}$/u;
const timestamp = z.number().int().positive();

const item = z.object({
  id: z.string().regex(/^si_[A-Za-z0-9_]+$/u),
  quantity: z.number().int().positive().max(Number.MAX_SAFE_INTEGER),
  current_period_start: timestamp,
  current_period_end: timestamp,
  price: z.object({
    id: z.string().regex(/^price_[A-Za-z0-9_]+$/u),
    currency: z.string().regex(/^[a-z]{3}$/u),
    unit_amount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
    recurring: z.object({ interval: z.string() }).nullable(),
  }),
});

const phase = z.object({
  start_date: timestamp,
  end_date: timestamp.nullable().optional(),
  items: z.array(
    z.object({
      price: z.union([z.string(), z.object({ id: z.string() })]),
      quantity: z.number().int().positive().nullable().optional(),
    }),
  ),
});

const schedule = z.object({
  object: z.literal('subscription_schedule'),
  id: z.string().regex(/^sub_sched_[A-Za-z0-9_]+$/u),
  status: z.string(),
  phases: z.array(phase),
});

const subscription = z.object({
  object: z.literal('subscription'),
  id: z.string().regex(subscriptionIdPattern),
  livemode: z.boolean(),
  status: z.string().min(1).max(64),
  cancel_at_period_end: z.boolean(),
  schedule: z.union([z.null(), z.string(), schedule]),
  items: z.object({ has_more: z.boolean(), data: z.array(z.unknown()) }),
});

/** Raised when the deadline leaves no room for another call, or when Stripe gave no answer. */
class UncertainOutcome extends Error {}

/** Raised for a definite Stripe refusal of a request. */
class RefusedRequest extends Error {}

/**
 * Applies subscription mutations with the Stripe SDK's pinned API version: idempotency keys
 * derived from the reservation's provider key, a 30-second timeout, no automatic retry and no
 * call started too close to the lease end. A Stripe 4xx other than an idempotency conflict or a
 * rate limit is a definite refusal; anything else leaves the outcome uncertain.
 */
export function createStripeSubscriptionMutationProvider(
  apiKey: string,
  liveMode: boolean,
  now: () => number = Date.now,
): SubscriptionMutationProvider {
  const stripe = new Stripe(apiKey, {
    timeout: mutationTimeoutMs,
    maxNetworkRetries: 0,
    httpClient: noRetryHttpClient(),
    telemetry: false,
  });

  const call = async <T>(deadline: Date, request: () => Promise<T>): Promise<T> => {
    if (deadline.getTime() - now() < minimumLeaseLeftMs) throw new UncertainOutcome();
    try {
      return await request();
    } catch (error: unknown) {
      if (isDefiniteRefusal(error)) throw new RefusedRequest();
      throw new UncertainOutcome();
    }
  };

  const readSubscription = async (subscriptionId: string, deadline: Date) => {
    const response: unknown = await call(deadline, () =>
      stripe.subscriptions.retrieve(subscriptionId, { expand: ['schedule'] }),
    );
    const decoded = subscription.safeParse(response);
    if (
      !decoded.success ||
      decoded.data.id !== subscriptionId ||
      decoded.data.livemode !== liveMode
    ) {
      throw new UncertainOutcome();
    }
    return decoded.data;
  };

  const send = async (
    mutation: SubscriptionMutation,
    key: string,
    deadline: Date,
  ): Promise<void> => {
    const options = (step: string): Stripe.RequestOptions => ({
      idempotencyKey: `${key}:${step}`,
    });
    const release = async (scheduleId: string | null): Promise<void> => {
      if (scheduleId === null) return;
      await call(deadline, () =>
        stripe.subscriptionSchedules.release(scheduleId, {}, options('release')),
      );
    };
    switch (mutation.kind) {
      case 'increase-seats': {
        await release(mutation.releaseScheduleId);
        const current = await readSubscription(mutation.subscriptionId, deadline);
        const seat = singleItem(current.items);
        await call(deadline, () =>
          stripe.subscriptions.update(
            mutation.subscriptionId,
            {
              items: [{ id: seat.id, quantity: mutation.quantity }],
              proration_behavior: 'always_invoice',
            },
            options('quantity'),
          ),
        );
        return;
      }
      case 'set-period-seats': {
        const current = await readSubscription(mutation.subscriptionId, deadline);
        const seat = singleItem(current.items);
        await call(deadline, () =>
          stripe.subscriptions.update(
            mutation.subscriptionId,
            {
              items: [{ id: seat.id, quantity: mutation.quantity }],
              proration_behavior: 'always_invoice',
              proration_date: mutation.prorateFrom,
            },
            options('period-seats'),
          ),
        );
        return;
      }
      case 'schedule-seat-decrease':
      case 'adjust-seat-decrease': {
        const scheduleId =
          mutation.scheduleId ??
          schedule.parse(
            await call(deadline, () =>
              stripe.subscriptionSchedules.create(
                { from_subscription: mutation.subscriptionId },
                options('schedule'),
              ),
            ),
          ).id;
        const existing = schedule.parse(
          await call(deadline, () => stripe.subscriptionSchedules.retrieve(scheduleId)),
        );
        const current = existing.phases.find(
          (candidate) =>
            candidate.start_date * 1000 <= now() &&
            (candidate.end_date ?? Number.MAX_SAFE_INTEGER) * 1000 > now(),
        );
        if (current === undefined) throw new UncertainOutcome();
        await call(deadline, () =>
          stripe.subscriptionSchedules.update(
            scheduleId,
            {
              end_behavior: 'release',
              phases: [
                {
                  items: [{ price: mutation.priceId, quantity: mutation.currentQuantity }],
                  start_date: current.start_date,
                  end_date: mutation.renewalAt,
                  proration_behavior: 'none',
                },
                {
                  items: [{ price: mutation.priceId, quantity: mutation.quantity }],
                  duration: { interval: mutation.interval, interval_count: 1 },
                  proration_behavior: 'none',
                },
              ],
            },
            options('phases'),
          ),
        );
        return;
      }
      case 'cancel-seat-decrease':
        await release(mutation.scheduleId);
        return;
      case 'schedule-free-return':
        await release(mutation.releaseScheduleId);
        await call(deadline, () =>
          stripe.subscriptions.update(
            mutation.subscriptionId,
            { cancel_at_period_end: true },
            options('cancel'),
          ),
        );
        return;
      case 'cancel-free-return':
        await call(deadline, () =>
          stripe.subscriptions.update(
            mutation.subscriptionId,
            { cancel_at_period_end: false },
            options('resume'),
          ),
        );
        return;
    }
  };

  return {
    async apply({ mutation, providerKey, deadline }) {
      assertNoActiveTransaction();
      if (
        !subscriptionIdPattern.test(mutation.subscriptionId) ||
        !/^[!-~]{1,200}$/u.test(providerKey)
      ) {
        return 'refused';
      }
      try {
        await send(mutation, providerKey, deadline);
        return 'applied';
      } catch (error: unknown) {
        return error instanceof RefusedRequest ? 'refused' : 'uncertain';
      }
    },

    async observe(subscriptionId, deadline) {
      assertNoActiveTransaction();
      const limit = deadline ?? new Date(now() + minimumLeaseLeftMs + mutationTimeoutMs);
      const current = await readSubscription(subscriptionId, limit);
      return toObserved(current);
    },
  };
}

/**
 * Cancels the subscription of a deleted organization at once with the same client policies as the
 * mutations: `prorate: false` credits nothing for the unused period and `invoice_now: false`
 * issues no final invoice, so nothing is refunded or charged, and the customer and its invoices
 * stay at Stripe. The idempotency key is `<providerKey>:cancel-now`.
 */
export function createStripeSubscriptionCancellationProvider(
  apiKey: string,
  liveMode: boolean,
  now: () => number = Date.now,
): SubscriptionCancellationProvider {
  const stripe = new Stripe(apiKey, {
    timeout: mutationTimeoutMs,
    maxNetworkRetries: 0,
    httpClient: noRetryHttpClient(),
    telemetry: false,
  });

  const call = async <T>(deadline: Date, request: () => Promise<T>): Promise<T> => {
    if (deadline.getTime() - now() < minimumLeaseLeftMs) throw new UncertainOutcome();
    try {
      return await request();
    } catch (error: unknown) {
      if (isDefiniteRefusal(error)) throw new RefusedRequest();
      throw new UncertainOutcome();
    }
  };

  return {
    async cancel({ subscriptionId, providerKey, deadline }) {
      assertNoActiveTransaction();
      if (!subscriptionIdPattern.test(subscriptionId) || !/^[!-~]{1,200}$/u.test(providerKey)) {
        return 'refused';
      }
      try {
        await call(deadline, () =>
          stripe.subscriptions.cancel(
            subscriptionId,
            { prorate: false, invoice_now: false },
            { idempotencyKey: `${providerKey}:cancel-now` },
          ),
        );
        return 'applied';
      } catch (error: unknown) {
        return error instanceof RefusedRequest ? 'refused' : 'uncertain';
      }
    },

    async readStatus(subscriptionId, deadline) {
      assertNoActiveTransaction();
      if (!subscriptionIdPattern.test(subscriptionId)) throw new RefusedRequest();
      const response: unknown = await call(deadline, () =>
        stripe.subscriptions.retrieve(subscriptionId),
      );
      const decoded = z
        .object({
          object: z.literal('subscription'),
          id: z.literal(subscriptionId),
          livemode: z.literal(liveMode),
          status: z.string().min(1).max(64),
        })
        .safeParse(response);
      if (!decoded.success) throw new UncertainOutcome();
      return decoded.data.status;
    },
  };
}

/**
 * Maps a subscription read with its expanded schedule to the observation the subscription record
 * keeps; `null` when the response is not a subscription of this mode or its schedule is not
 * expanded.
 */
export function readObservedSubscription(
  response: unknown,
  subscriptionId: string,
  liveMode: boolean,
): ObservedSubscription | null {
  const decoded = subscription.safeParse(response);
  if (
    !decoded.success ||
    decoded.data.id !== subscriptionId ||
    decoded.data.livemode !== liveMode ||
    typeof decoded.data.schedule === 'string'
  ) {
    return null;
  }
  return toObserved(decoded.data);
}

/** Reads the single licensed seat item of a subscription. */
function singleItem(items: { readonly has_more: boolean; readonly data: readonly unknown[] }) {
  if (items.has_more || items.data.length !== 1) throw new RefusedRequest();
  const decoded = item.safeParse(items.data[0]);
  if (!decoded.success) throw new UncertainOutcome();
  return decoded.data;
}

/** Maps a decoded subscription and its schedule to the domain observation. */
function toObserved(current: z.output<typeof subscription>): ObservedSubscription {
  let seat: z.output<typeof item> | null = null;
  if (!current.items.has_more && current.items.data.length === 1) {
    const decoded = item.safeParse(current.items.data[0]);
    if (decoded.success) seat = decoded.data;
  }
  const attached = typeof current.schedule === 'object' ? current.schedule : null;
  if (typeof current.schedule === 'string') throw new UncertainOutcome();
  const renewal =
    seat === null || attached === null
      ? undefined
      : attached.phases.find((candidate) => candidate.start_date === seat.current_period_end);
  return {
    subscriptionId: current.id,
    status: current.status,
    item:
      seat?.price.unit_amount == null || seat.price.recurring === null
        ? null
        : {
            priceId: seat.price.id,
            interval: seat.price.recurring.interval,
            unitAmountMinorUnits: seat.price.unit_amount,
            currency: seat.price.currency.toUpperCase(),
            quantity: seat.quantity,
            periodStart: new Date(seat.current_period_start * 1000),
            periodEnd: new Date(seat.current_period_end * 1000),
          },
    cancelAtPeriodEnd: current.cancel_at_period_end,
    scheduleId: attached?.id ?? null,
    renewalPhaseQuantity: renewal?.items[0]?.quantity ?? null,
  };
}

/** Classifies a Stripe error: a client error the request itself caused is definite. */
function isDefiniteRefusal(error: unknown): boolean {
  if (!(error instanceof Stripe.errors.StripeError)) return false;
  const status = error.statusCode;
  return status !== undefined && status >= 400 && status < 500 && status !== 409 && status !== 429;
}

/** Prevents the SDK's implicit retry of a POST after a closed connection, even at zero retries. */
function noRetryHttpClient(): Stripe.HttpClient {
  const transport = Stripe.createNodeHttpClient();
  return {
    getClientName: () => transport.getClientName(),
    makeRequest(host, port, path, method, headers, data, protocol, timeout) {
      const response = transport.makeRequest(
        host,
        port,
        path,
        method,
        headers,
        data,
        protocol,
        timeout,
      );
      return method === 'POST'
        ? response.catch(() => {
            throw new UncertainOutcome();
          })
        : response;
    },
  };
}

import { z } from 'zod';

import type { SubscriptionMutation } from '../../../../../domain/value-objects/subscriptions/subscription-mutation.value-object.js';

const id = (prefix: string) =>
  z
    .string()
    .max(255)
    .regex(new RegExp(`^${prefix}_[A-Za-z0-9_]+$`, 'u'));
const seats = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const inUse = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const epoch = z.number().int().positive();

/** Validates the stored Stripe change of a reservation before it is sent again. */
const storedMutation: z.ZodType<SubscriptionMutation> = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('increase-seats'),
    subscriptionId: id('sub'),
    quantity: seats,
    seatsInUse: inUse,
    releaseScheduleId: id('sub_sched').nullable(),
  }),
  z.object({
    kind: z.literal('schedule-seat-decrease'),
    subscriptionId: id('sub'),
    scheduleId: id('sub_sched').nullable(),
    priceId: id('price'),
    interval: z.enum(['month', 'year']),
    currentQuantity: seats,
    requestedQuantity: seats.max(10_000),
    quantity: seats,
    seatsInUse: inUse,
    renewalAt: epoch,
  }),
  z.object({
    kind: z.literal('adjust-seat-decrease'),
    subscriptionId: id('sub'),
    scheduleId: id('sub_sched'),
    priceId: id('price'),
    interval: z.enum(['month', 'year']),
    currentQuantity: seats,
    requestedQuantity: seats.max(10_000),
    quantity: seats,
    seatsInUse: inUse,
    renewalAt: epoch,
  }),
  z.object({
    kind: z.literal('set-period-seats'),
    subscriptionId: id('sub'),
    quantity: seats,
    seatsInUse: inUse,
    prorateFrom: epoch,
    renewal: z.boolean(),
  }),
  z.object({
    kind: z.literal('cancel-seat-decrease'),
    subscriptionId: id('sub'),
    scheduleId: id('sub_sched'),
    seatsInUse: inUse,
  }),
  z.object({
    kind: z.literal('schedule-free-return'),
    subscriptionId: id('sub'),
    releaseScheduleId: id('sub_sched').nullable(),
    effectiveAt: epoch,
  }),
  z.object({ kind: z.literal('cancel-free-return'), subscriptionId: id('sub') }),
]);

/** Reads a stored reservation target; throws on a value Billing never wrote. */
export function toSubscriptionMutation(value: unknown): SubscriptionMutation {
  return storedMutation.parse(value);
}

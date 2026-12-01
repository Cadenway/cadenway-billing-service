import { z } from 'zod';

import type { SubscriptionRecord } from '../../../../../domain/value-objects/subscriptions/subscription-record.value-object.js';

const count = z.coerce.number().int().positive().max(Number.MAX_SAFE_INTEGER);
const nullableCount = count.nullable();

/** Columns of `subscription_records` read with the bound subscription. */
export const subscriptionRecordRow = z.object({
  version: count,
  plan: z.enum(['free', 'team']),
  status: z.enum(['none', 'active', 'trialing', 'past-due', 'unpaid', 'paused', 'incomplete']),
  subscription_id: z.string().nullable(),
  price_id: z.string().nullable(),
  price_interval: z.string().nullable(),
  price_unit_amount: z.coerce.number().int().nonnegative().nullable(),
  price_currency: z.string().nullable(),
  period_start: z.date().nullable(),
  period_end: z.date().nullable(),
  seat_quantity: nullableCount,
  schedule_id: z.string().nullable(),
  scheduled_seat_requested: nullableCount,
  scheduled_seat_quantity: nullableCount,
  scheduled_seat_effective_at: z.date().nullable(),
  scheduled_plan: z.literal('free').nullable(),
  scheduled_plan_effective_at: z.date().nullable(),
  renewal_seat_floor: nullableCount.optional(),
});

/** Maps a record row to the domain record; the columns' checks keep the pairs consistent. */
export function toSubscriptionRecord(
  row: z.output<typeof subscriptionRecordRow>,
): SubscriptionRecord {
  return {
    version: row.version,
    plan: row.plan,
    status: row.status,
    subscriptionId: row.subscription_id,
    price:
      row.price_id === null ||
      row.price_interval === null ||
      row.price_unit_amount === null ||
      row.price_currency === null
        ? null
        : {
            priceId: row.price_id,
            interval: row.price_interval,
            unitAmountMinorUnits: row.price_unit_amount,
            currency: row.price_currency,
          },
    billingPeriod:
      row.period_start === null || row.period_end === null
        ? null
        : { start: row.period_start, end: row.period_end },
    seatQuantity: row.seat_quantity,
    scheduleId: row.schedule_id,
    scheduledSeatChange:
      row.scheduled_seat_requested === null ||
      row.scheduled_seat_quantity === null ||
      row.scheduled_seat_effective_at === null
        ? null
        : {
            requestedQuantity: row.scheduled_seat_requested,
            quantity: row.scheduled_seat_quantity,
            effectiveAt: row.scheduled_seat_effective_at,
          },
    scheduledPlanChange:
      row.scheduled_plan === null || row.scheduled_plan_effective_at === null
        ? null
        : { plan: row.scheduled_plan, effectiveAt: row.scheduled_plan_effective_at },
    renewalSeatFloor: row.renewal_seat_floor ?? null,
  };
}

/** Parameters `$2` to `$18` of a record write, in column order. */
export function recordParameters(record: SubscriptionRecord): readonly unknown[] {
  return [
    record.version,
    record.plan,
    record.status,
    record.price?.priceId ?? null,
    record.price?.interval ?? null,
    record.price?.unitAmountMinorUnits ?? null,
    record.price?.currency ?? null,
    record.billingPeriod?.start ?? null,
    record.billingPeriod?.end ?? null,
    record.seatQuantity,
    record.scheduleId,
    record.scheduledSeatChange?.requestedQuantity ?? null,
    record.scheduledSeatChange?.quantity ?? null,
    record.scheduledSeatChange?.effectiveAt ?? null,
    record.scheduledPlanChange?.plan ?? null,
    record.scheduledPlanChange?.effectiveAt ?? null,
    record.renewalSeatFloor ?? null,
  ];
}

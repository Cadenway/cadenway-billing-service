import { MonthlyUsageError } from '../../errors/monthly/monthly-usage.error.js';
import type { MonthlyQuotaThresholdReached } from '../../events/quotas/monthly-quota-threshold-reached.event.js';
import type { MonthlyMetric } from '../../value-objects/monthly/monthly-metric.value-object.js';

const warningThresholdPercent = 80;

/** Upper bound of `retryAfterSeconds` in `BillingQuotaStatus`: 31 days. */
const maxRetryAfterSeconds = 2_678_400;

/**
 * Whether the counter of the month has used up a `limited` allowance, that is reached 100 percent
 * (`getBillingQuotaStatusInternal` of `openapi/internal/billing-service.yaml`). Only a `limited`
 * allowance is passed here: `unlimited` and `contract` allowances are never exceeded.
 *
 * @throws {MonthlyUsageError} When the counter or the limit is not a valid safe integer.
 */
export function monthlyAllowanceExceeded(used: number, limit: number): boolean {
  assertValidUsage(used);
  assertValidLimit(limit);
  return used >= limit;
}

/**
 * Returns the threshold fact when one increment moves the counter of a month from below 80
 * percent of a `limited` allowance to at least 80 percent (`quota.threshold-reached.v2` of
 * `asyncapi/billing-service.yaml`; the threshold of Organization › Quotas and usage). A counter only
 * grows within a month, so a month crosses once for a given allowance; a plan change that raises
 * the allowance above the counter lets it cross again.
 *
 * @throws {MonthlyUsageError} When a counter or the limit is invalid, or the counter decreases.
 */
export function monthlyThresholdCrossedAt(
  metric: MonthlyMetric,
  periodStart: Date,
  usedBefore: number,
  usedAfter: number,
  limit: number,
): MonthlyQuotaThresholdReached | undefined {
  assertValidUsage(usedBefore);
  assertValidUsage(usedAfter);
  assertValidLimit(limit);
  if (usedAfter < usedBefore) throw new MonthlyUsageError('invalid-usage');
  const threshold = BigInt(limit) * BigInt(warningThresholdPercent);
  if (BigInt(usedBefore) * 100n >= threshold || BigInt(usedAfter) * 100n < threshold) {
    return undefined;
  }
  return {
    metric,
    used: usedAfter,
    limit,
    thresholdPercent: warningThresholdPercent,
    periodStart,
  };
}

/**
 * Whether a pending monthly crossing still holds when it is confirmed: the counter of its month
 * and generation is at least 80 percent of the allowance recorded with the crossing, whatever
 * the current month or plan (`asyncapi/billing-service.yaml`, monthly crossings).
 *
 * @throws {MonthlyUsageError} When the counter or the limit is invalid.
 */
export function monthlyThresholdHolds(used: number, limit: number): boolean {
  assertValidUsage(used);
  assertValidLimit(limit);
  return BigInt(used) * 100n >= BigInt(limit) * BigInt(warningThresholdPercent);
}

/**
 * The whole seconds from `now` until the end of the month, at least 1 and at most 31 days
 * (`retryAfterSeconds` of `BillingQuotaStatus`). It rounds up, so a caller never retries before
 * the month ends.
 *
 * @throws {MonthlyUsageError} When an instant is not a valid date.
 */
export function secondsUntilPeriodEnd(periodEnd: Date, now: Date): number {
  const remaining = periodEnd.getTime() - now.getTime();
  if (Number.isNaN(remaining)) throw new MonthlyUsageError('invalid-instant');
  return Math.min(maxRetryAfterSeconds, Math.max(1, Math.ceil(remaining / 1_000)));
}

function assertValidUsage(used: number): void {
  if (!Number.isSafeInteger(used) || used < 0) throw new MonthlyUsageError('invalid-usage');
}

function assertValidLimit(limit: number): void {
  if (!Number.isSafeInteger(limit) || limit < 1) throw new MonthlyUsageError('invalid-limit');
}

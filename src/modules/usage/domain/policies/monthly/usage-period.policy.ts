import { MonthlyUsageError } from '../../errors/monthly/monthly-usage.error.js';
import type { UsagePeriod } from '../../value-objects/monthly/usage-period.value-object.js';

/**
 * Returns the UTC calendar month that contains an instant (`BillingUsagePeriod` of
 * `components/billing.yaml`): the monthly counters do not follow the billing period of a paid
 * subscription. API calls are counted in the month of `windowStart` and automation runs in the
 * month of `occurredAt` (`asyncapi/api-gateway.yaml`, `asyncapi/automation-service.yaml`).
 *
 * @throws {MonthlyUsageError} When the instant is not a valid date.
 */
export function usagePeriodOf(instant: Date): UsagePeriod {
  const time = instant.getTime();
  if (Number.isNaN(time)) throw new MonthlyUsageError('invalid-instant');
  const year = instant.getUTCFullYear();
  const month = instant.getUTCMonth();
  return {
    start: new Date(Date.UTC(year, month, 1)),
    end: new Date(Date.UTC(year, month + 1, 1)),
  };
}

/**
 * Validates the units one source event adds to a monthly counter: a positive safe integer, as
 * `calls` of `api-usage.recorded.v1` and one run per `automation.executed.v1`.
 *
 * @throws {MonthlyUsageError} When the count is not a positive safe integer.
 */
export function monthlyIncrement(units: number): number {
  if (!Number.isSafeInteger(units) || units < 1) throw new MonthlyUsageError('invalid-units');
  return units;
}

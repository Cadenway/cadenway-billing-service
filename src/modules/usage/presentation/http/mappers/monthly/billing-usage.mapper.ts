import type { GetMonthlyUsageOutput } from '../../../../application/use-cases/queries/monthly/get-monthly-usage/get-monthly-usage.output.js';
import type { MonthlyMetricUsage } from '../../../../application/models/monthly/monthly-metric-usage.model.js';

/** Maps one metric with its instant in the contract's UTC date-time format. */
function presentMetric(usage: MonthlyMetricUsage): Readonly<Record<string, unknown>> {
  return {
    used: usage.used,
    allowance: usage.allowance,
    measuredSince: usage.measuredSince.toISOString(),
  };
}

/**
 * Maps the monthly usage query to the unvalidated `BillingUsage` body; the controller validates it
 * against the installed contract before answering.
 */
export function presentBillingUsage(
  usage: GetMonthlyUsageOutput,
): Readonly<Record<string, unknown>> {
  return {
    period: { start: usage.period.start.toISOString(), end: usage.period.end.toISOString() },
    apiCalls: presentMetric(usage.apiCalls),
    automationRuns: presentMetric(usage.automationRuns),
  };
}

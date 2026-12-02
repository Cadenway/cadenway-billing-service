import type { UsagePeriod } from '../../../../../domain/value-objects/monthly/usage-period.value-object.js';
import type { MonthlyMetricUsage } from '../../../../models/monthly/monthly-metric-usage.model.js';

/** The counters of the current UTC month with the allowances of the current plan. */
export interface GetMonthlyUsageOutput {
  // #region Properties
  /** Current UTC calendar month. */
  readonly period: UsagePeriod;

  /** Public API calls of the month. */
  readonly apiCalls: MonthlyMetricUsage;

  /** Successful automation runs of the month. */
  readonly automationRuns: MonthlyMetricUsage;
  // #endregion
}

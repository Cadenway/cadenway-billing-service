import type { MonthlyMetric } from '../../value-objects/monthly/monthly-metric.value-object.js';

/**
 * A monthly counter crossed 80 percent of a `limited` allowance in one UTC calendar month
 * (`quota.threshold-reached.v2` of `asyncapi/billing-service.yaml`). Organization › Quotas
 * and usage uses the same threshold as for seats and storage.
 */
export interface MonthlyQuotaThresholdReached {
  // #region Properties
  /** The counted metric whose allowance was crossed. */
  readonly metric: MonthlyMetric;

  /** Counter of the month after the crossing, in API calls or automation runs. */
  readonly used: number;

  /** The `limited` allowance against which the crossing was measured. */
  readonly limit: number;

  /** The notification threshold reached by this increment. */
  readonly thresholdPercent: 80;

  /** First instant of the UTC calendar month the counter belongs to. */
  readonly periodStart: Date;
  // #endregion
}

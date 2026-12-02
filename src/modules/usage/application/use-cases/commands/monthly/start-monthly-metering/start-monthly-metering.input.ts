import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** The metric whose source consumer is about to start. */
export interface StartMonthlyMeteringInput {
  // #region Properties
  /** Metric whose start is recorded. */
  readonly metric: MonthlyMetric;
  // #endregion
}

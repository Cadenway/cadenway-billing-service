import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** The metric whose durable consumer has just been registered. */
export interface StartMonthlyMeteringInput {
  // #region Properties
  /** Metric whose start is recorded. */
  readonly metric: MonthlyMetric;

  /** Creation time JetStream reports for the registered durable, its identity across restarts. */
  readonly consumerCreatedAt: string;
  // #endregion
}

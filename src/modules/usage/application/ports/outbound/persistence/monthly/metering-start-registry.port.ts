import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Records, once per deployment, when Billing started consuming the source events of a metric. */
export interface MeteringStartRegistry {
  // #region Methods
  /** Keeps the first recorded start and returns it; later calls never move it. */
  recordStart(metric: MonthlyMetric): Promise<Date>;
  // #endregion
}

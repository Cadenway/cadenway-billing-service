import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Counter operations bound to one tenant transaction. */
export interface MonthlyUsageTransaction {
  // #region Methods
  /**
   * Returns the start of the metric's current generation, null when none is recorded, and holds a
   * shared lock on it until commit, so a new generation is recorded before or after this increment.
   */
  lockStart(metric: MonthlyMetric): Promise<Date | null>;

  /** Adds the units to the organization's counter of the metric, month and generation. */
  add(
    metric: MonthlyMetric,
    periodStart: Date,
    generationStart: Date,
    units: number,
  ): Promise<void>;
  // #endregion
}

import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Counter operations bound to one tenant transaction. */
export interface MonthlyUsageTransaction {
  // #region Methods
  /**
   * Returns the metric's measurement start, null when none is recorded, and holds a shared lock
   * on it until commit so that a coverage restart waits for this increment or precedes it.
   */
  lockStart(metric: MonthlyMetric): Promise<Date | null>;

  /** Adds the units to the organization's counter of the metric for the month at `periodStart`. */
  add(metric: MonthlyMetric, periodStart: Date, units: number): Promise<void>;
  // #endregion
}

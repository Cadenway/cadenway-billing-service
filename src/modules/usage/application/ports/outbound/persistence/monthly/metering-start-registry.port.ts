import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Keeps each metric's measurement start in step with the durable consumer delivering it. */
export interface MeteringStartRegistry {
  // #region Methods
  /**
   * Returns the stored start while the same durable delivers. When none is stored or the durable
   * was created again, atomically sets the start to the durable's creation time and deletes the
   * metric's counters of that month and later, then returns the new start.
   */
  syncStart(metric: MonthlyMetric, consumerCreatedAt: string): Promise<Date>;
  // #endregion
}

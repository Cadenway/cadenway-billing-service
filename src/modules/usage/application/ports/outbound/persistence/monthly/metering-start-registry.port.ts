import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/**
 * Records when this deployment started consuming the source events of a metric without a gap,
 * identified by the durable consumer delivering them.
 */
export interface MeteringStartRegistry {
  // #region Methods
  /**
   * Keeps the stored start while the same durable delivers, and restarts it at the current time when
   * none is stored or the durable was created again. Returns the resulting start.
   */
  recordStart(metric: MonthlyMetric, consumerCreatedAt: string): Promise<Date>;
  // #endregion
}

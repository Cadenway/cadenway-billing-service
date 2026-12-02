import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Keeps each metric's current metering generation in step with the durable delivering it. */
export interface MeteringStartRegistry {
  // #region Methods
  /**
   * Records the durable's creation time as the metric's generation when none is stored or it is
   * strictly later than the stored start, and returns the current start. An older or equal identity,
   * such as a replica's cached one, changes nothing. No counter is deleted.
   */
  syncStart(metric: MonthlyMetric, consumerCreatedAt: string): Promise<Date>;
  // #endregion
}

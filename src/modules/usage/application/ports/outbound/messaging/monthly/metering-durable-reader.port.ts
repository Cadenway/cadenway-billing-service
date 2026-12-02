import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Reads the identity of the durable consumer that delivers a metric's source events. */
export interface MeteringDurableReader {
  // #region Methods
  /** Returns the durable's broker creation time, or null when the broker cannot confirm it. */
  read(metric: MonthlyMetric): Promise<string | null>;
  // #endregion
}

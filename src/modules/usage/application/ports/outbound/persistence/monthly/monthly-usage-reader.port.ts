import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import type { MonthlyCounter } from '../../../../models/monthly/monthly-counter.model.js';

/** Reads the monthly counters of the signed organization. */
export interface MonthlyUsageReader {
  // #region Methods
  /** Returns every metric's counter for the month starting at `periodStart`, in the tenant scope. */
  read(
    organizationId: string,
    periodStart: Date,
  ): Promise<Readonly<Record<MonthlyMetric, MonthlyCounter>>>;
  // #endregion
}

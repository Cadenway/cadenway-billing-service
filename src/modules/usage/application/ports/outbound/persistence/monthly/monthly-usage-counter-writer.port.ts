import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/**
 * Adds units to a monthly counter. The adapter joins the enclosing tenant transaction, so the
 * increment commits with the kit's event receipt or not at all.
 */
export interface MonthlyUsageCounterWriter {
  // #region Methods
  /** Adds the units to the organization's counter of the metric for the month at `periodStart`. */
  add(
    organizationId: string,
    metric: MonthlyMetric,
    periodStart: Date,
    units: number,
  ): Promise<void>;
  // #endregion
}

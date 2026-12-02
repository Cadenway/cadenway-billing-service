import type { MonthlyQuotaThresholdReached } from '../../../../../domain/events/quotas/monthly-quota-threshold-reached.event.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Counter operations bound to one tenant transaction. */
export interface MonthlyUsageTransaction {
  // #region Methods
  /**
   * Returns the start of the metric's current generation, null when none is recorded, and holds a
   * shared lock on it until commit, so a new generation is recorded before or after this increment.
   */
  lockStart(metric: MonthlyMetric): Promise<Date | null>;

  /**
   * Adds the units to the organization's counter of the metric, month and generation and returns
   * the counter after the increment. The counter row stays locked until commit, so concurrent
   * increments of the same counter observe each other's totals.
   */
  add(
    metric: MonthlyMetric,
    periodStart: Date,
    generationStart: Date,
    units: number,
  ): Promise<number>;

  /**
   * Keeps the crossing pending for its organization, metric and month, with the generation of
   * the counter and the allowance it was measured against, and a quota version above every
   * earlier crossing of the metric. The month keeps one crossing: a crossing at the same or a
   * lower allowance than the one already recorded for the month, pending or confirmed, changes
   * nothing, so a new generation restarting the counter does not cross the month again.
   */
  recordThreshold(fact: MonthlyQuotaThresholdReached, generationStart: Date): Promise<void>;
  // #endregion
}

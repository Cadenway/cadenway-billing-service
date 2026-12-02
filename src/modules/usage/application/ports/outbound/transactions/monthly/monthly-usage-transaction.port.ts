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
   * Records the crossing as a new pending crossing of its organization, metric, month and
   * allowance, with the generation of the counter and a quota version above every earlier
   * crossing of the metric. A month crosses once per allowance: when a crossing at this
   * allowance is already recorded for the month, pending or published, nothing changes, so a new
   * generation restarting the counter does not cross again. An earlier pending crossing is never
   * replaced.
   */
  recordThreshold(fact: MonthlyQuotaThresholdReached, generationStart: Date): Promise<void>;
  // #endregion
}

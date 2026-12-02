import type { MonthlyQuotaThresholdReached } from '../../../../../domain/events/quotas/monthly-quota-threshold-reached.event.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import type { MonthlyThresholdCrossing } from '../../../../models/monthly/monthly-threshold-crossing.model.js';

/** Confirmation operations bound to one organization's tenant transaction. */
export interface MonthlyThresholdTransaction {
  // #region Methods
  /** Locks the month's crossing until commit and returns it while it is pending, otherwise null. */
  lockPending(metric: MonthlyMetric, periodStart: Date): Promise<MonthlyThresholdCrossing | null>;

  /** Reads the counter of the month in the given generation, zero without a row. */
  counter(metric: MonthlyMetric, periodStart: Date, generationStart: Date): Promise<number>;

  /** Appends `quota.threshold-reached.v2` to the outbox in this transaction. */
  publish(version: number, fact: MonthlyQuotaThresholdReached): Promise<void>;

  /**
   * Settles the pending crossing: `confirmed` keeps it as the month's published crossing,
   * `discarded` removes it.
   */
  settle(
    metric: MonthlyMetric,
    periodStart: Date,
    outcome: 'confirmed' | 'discarded',
  ): Promise<void>;
  // #endregion
}

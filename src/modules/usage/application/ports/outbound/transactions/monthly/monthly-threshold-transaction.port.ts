import type { MonthlyQuotaThresholdReached } from '../../../../../domain/events/quotas/monthly-quota-threshold-reached.event.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import type { MonthlyThresholdCrossing } from '../../../../models/monthly/monthly-threshold-crossing.model.js';

/** Confirmation operations bound to one organization's tenant transaction. */
export interface MonthlyThresholdTransaction {
  // #region Methods
  /** Locks the crossing of this version until commit and returns it while pending, else null. */
  lockPending(
    metric: MonthlyMetric,
    eventVersion: number,
  ): Promise<MonthlyThresholdCrossing | null>;

  /** Reads the counter of the month in the given generation, zero without a row. */
  counter(metric: MonthlyMetric, periodStart: Date, generationStart: Date): Promise<number>;

  /** Appends `quota.threshold-reached.v2` to the outbox in this transaction. */
  publish(version: number, fact: MonthlyQuotaThresholdReached): Promise<void>;

  /**
   * Settles the pending crossing: `confirmed` keeps it as a published crossing of its month and
   * allowance, `discarded` removes it.
   */
  settle(
    metric: MonthlyMetric,
    eventVersion: number,
    outcome: 'confirmed' | 'discarded',
  ): Promise<void>;

  /**
   * Counts a failed confirmation of a still pending crossing and postpones its next attempt with
   * an exponential delay, so other crossings are confirmed meanwhile.
   */
  postpone(metric: MonthlyMetric, eventVersion: number): Promise<void>;
  // #endregion
}

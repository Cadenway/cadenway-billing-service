import type { PendingMonthlyThreshold } from '../../../../models/monthly/pending-monthly-threshold.model.js';

/** Lists pending monthly crossings across organizations, in bounded system reads. */
export interface PendingMonthlyThresholdReader {
  // #region Methods
  /**
   * Returns at most `limit` pending crossings whose next attempt is due, the earliest due first.
   * A crossing is listed only when no lower version of its organization and metric is pending,
   * so the crossings of a metric are published in version order; a postponed crossing gives way
   * to the others.
   */
  list(limit: number): Promise<readonly PendingMonthlyThreshold[]>;
  // #endregion
}

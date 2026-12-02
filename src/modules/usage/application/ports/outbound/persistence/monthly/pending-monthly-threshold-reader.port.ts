import type { PendingMonthlyThreshold } from '../../../../models/monthly/pending-monthly-threshold.model.js';

/** Lists pending monthly crossings across organizations, in bounded system reads. */
export interface PendingMonthlyThresholdReader {
  // #region Methods
  /** Returns at most `limit` pending crossings, the oldest first. */
  list(limit: number): Promise<readonly PendingMonthlyThreshold[]>;
  // #endregion
}

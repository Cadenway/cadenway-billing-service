import type { PendingMonthlyThreshold } from '../../../../models/monthly/pending-monthly-threshold.model.js';

/** What one confirmation pass over the pending monthly crossings did. */
export interface ConfirmMonthlyThresholdsOutput {
  // #region Properties
  /** Crossings published as `quota.threshold-reached.v2`. */
  readonly confirmed: number;

  /** Crossings removed because their counter no longer reached the threshold. */
  readonly discarded: number;

  /** Crossings the pass could not settle; they stay pending and are postponed. */
  readonly failed: readonly (PendingMonthlyThreshold & { readonly error: unknown })[];
  // #endregion
}

import type { MonthlyMetric } from '../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/**
 * Identifies a pending monthly crossing by its quota version, unique per organization and metric.
 */
export interface PendingMonthlyThreshold {
  // #region Properties
  /** Organization whose counter crossed the threshold. */
  readonly organizationId: string;

  /** The counted metric. */
  readonly metric: MonthlyMetric;

  /** Quota version of the crossing. */
  readonly eventVersion: number;
  // #endregion
}

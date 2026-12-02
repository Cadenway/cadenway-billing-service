import type { MonthlyMetric } from '../../../domain/value-objects/monthly/monthly-metric.value-object.js';

/** Identifies a pending monthly crossing: one per organization, metric and UTC month. */
export interface PendingMonthlyThreshold {
  // #region Properties
  /** Organization whose counter crossed the threshold. */
  readonly organizationId: string;

  /** The counted metric. */
  readonly metric: MonthlyMetric;

  /** First instant of the UTC calendar month of the crossing. */
  readonly periodStart: Date;
  // #endregion
}

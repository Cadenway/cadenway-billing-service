import type { MonthlyAllowance } from './monthly-allowance.model.js';

/** The counter of one metric for the current month with the allowance of the current plan. */
export interface MonthlyMetricUsage {
  // #region Properties
  /** Units counted in the month; a lower bound of the real use. */
  readonly used: number;

  /** Allowance of the current plan at the time of the read. */
  readonly allowance: MonthlyAllowance;

  /** When Billing started consuming the source events of the metric. */
  readonly measuredSince: Date;
  // #endregion
}

import type { MonthlyAllowance } from './monthly-allowance.model.js';

/** Allowances of the current plan for both counted metrics, read at the same time. */
export interface MonthlyAllowances {
  // #region Properties
  /** Public API calls per UTC calendar month. */
  readonly apiCalls: MonthlyAllowance;

  /** Successful automation runs per UTC calendar month. */
  readonly automationRuns: MonthlyAllowance;
  // #endregion
}

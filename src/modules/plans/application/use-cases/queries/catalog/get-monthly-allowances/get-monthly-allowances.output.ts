import type { PlanMonthlyAllowance } from '../../../../models/catalog/plan-monthly-allowance.model.js';

/** Monthly allowances of one plan for the metrics Billing counts per UTC calendar month. */
export interface GetMonthlyAllowancesOutput {
  // #region Properties
  /** Public API calls per month. */
  readonly apiCalls: PlanMonthlyAllowance;

  /** Successful automation runs per month. */
  readonly automationRuns: PlanMonthlyAllowance;
  // #endregion
}

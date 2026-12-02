import type { MonthlyAllowances } from '../../../../models/monthly/monthly-allowances.model.js';

/** Reads the monthly allowances of an organization's current plan. */
export interface MonthlyAllowanceReader {
  // #region Methods
  /** Rejects when the current plan cannot be established. */
  read(organizationId: string): Promise<MonthlyAllowances>;
  // #endregion
}

import type { UsagePeriod } from '../../../../../domain/value-objects/monthly/usage-period.value-object.js';
import type { MonthlyAllowanceStatus } from '../../../../models/monthly/monthly-allowance-status.model.js';

/** Whether each monthly allowance of the current UTC month is used up (`BillingQuotaStatus`). */
export interface GetBillingQuotaStatusOutput {
  // #region Properties
  /** Current UTC calendar month. */
  readonly period: UsagePeriod;

  /** Public API calls; the gateway refuses personal API token requests while exceeded. */
  readonly apiCalls: MonthlyAllowanceStatus;

  /** Automation runs; automation-service skips executions while exceeded. */
  readonly automationRuns: MonthlyAllowanceStatus;
  // #endregion
}

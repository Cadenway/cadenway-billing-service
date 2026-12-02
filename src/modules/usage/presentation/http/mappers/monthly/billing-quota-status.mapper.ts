import type { GetBillingQuotaStatusOutput } from '../../../../application/use-cases/queries/monthly/get-billing-quota-status/get-billing-quota-status.output.js';

/**
 * Maps the quota status query to the unvalidated `BillingQuotaStatus` body; the controller
 * validates it against the installed contract before answering.
 */
export function presentBillingQuotaStatus(
  status: GetBillingQuotaStatusOutput,
): Readonly<Record<string, unknown>> {
  return {
    period: { start: status.period.start.toISOString(), end: status.period.end.toISOString() },
    apiCalls: status.apiCalls,
    automationRuns: status.automationRuns,
  };
}

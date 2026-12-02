/**
 * Metrics Billing counts per UTC calendar month (`BillingUsage` of `components/billing.yaml`):
 * public API calls from `api-usage.recorded.v1` and automation runs from `automation.executed.v1`.
 */
export type MonthlyMetric = 'api-calls' | 'automation-runs';

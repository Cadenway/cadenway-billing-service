/**
 * Monthly allowance of a plan for one metered metric, as `BillingAllowance` of
 * `components/billing.yaml` publishes it: a number of units per UTC calendar month, no limit, or
 * set by an Enterprise contract.
 */
export type PlanMonthlyAllowance =
  | { readonly kind: 'limited'; readonly limit: number }
  | { readonly kind: 'unlimited' }
  | { readonly kind: 'contract' };

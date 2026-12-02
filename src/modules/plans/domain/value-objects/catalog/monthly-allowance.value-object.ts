/**
 * Monthly allowance of one plan for one metered metric (`BillingAllowance` of
 * `components/billing.yaml`): a published number of units per UTC calendar month, no limit, or the
 * allowance an Enterprise contract sets and Billing does not hold.
 */
export type MonthlyAllowance =
  | { readonly kind: 'limited'; readonly limit: number }
  | { readonly kind: 'unlimited' }
  | { readonly kind: 'contract' };

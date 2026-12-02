/**
 * Monthly allowance of the current plan for one counted metric, as the plan catalog derives it:
 * `limited` to a published number of units, `unlimited`, or set by an Enterprise `contract`.
 */
export type MonthlyAllowance =
  | { readonly kind: 'limited'; readonly limit: number }
  | { readonly kind: 'unlimited' }
  | { readonly kind: 'contract' };

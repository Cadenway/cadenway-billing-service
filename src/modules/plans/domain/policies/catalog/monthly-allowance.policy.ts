import type { MonthlyAllowance } from '../../value-objects/catalog/monthly-allowance.value-object.js';
import type { PlanOffer } from '../../value-objects/catalog/plan-offer.value-object.js';

/**
 * Derives the monthly allowance of a plan from its catalog value (`BillingAllowance` of
 * `components/billing.yaml`, contracts 0.53.0): Enterprise allowances are set by contract whatever
 * the catalog publishes, a published number is `limited`, and a catalog `null` on another plan
 * (automation runs on Free) is `unlimited`.
 */
export function monthlyAllowance(
  plan: PlanOffer['plan'],
  catalogValue: number | null,
): MonthlyAllowance {
  if (plan === 'enterprise') return { kind: 'contract' };
  if (catalogValue === null) return { kind: 'unlimited' };
  return { kind: 'limited', limit: catalogValue };
}

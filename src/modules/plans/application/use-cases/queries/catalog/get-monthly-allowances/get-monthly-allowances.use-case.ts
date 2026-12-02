import { monthlyAllowance } from '../../../../../domain/policies/catalog/monthly-allowance.policy.js';
import { PLAN_CATALOG } from '../../../../../domain/value-objects/catalog/plan-catalog.value-object.js';
import type { GetMonthlyAllowancesInput } from './get-monthly-allowances.input.js';
import type { GetMonthlyAllowancesOutput } from './get-monthly-allowances.output.js';

/**
 * Reads the monthly API call and automation run allowances of a plan from the published catalog.
 * Holds no organization data and never consults Stripe.
 */
export class GetMonthlyAllowances {
  // #region Methods
  /** Returns both allowances; throws when the plan is missing from the catalog. */
  public execute(input: GetMonthlyAllowancesInput): GetMonthlyAllowancesOutput {
    const offer = PLAN_CATALOG.find((candidate) => candidate.plan === input.plan);
    if (offer === undefined) throw new Error('The plan is missing from the catalog.');
    return {
      apiCalls: monthlyAllowance(offer.plan, offer.limits.apiCallsPerMonth),
      automationRuns: monthlyAllowance(offer.plan, offer.limits.automationRunsPerMonth),
    };
  }
  // #endregion
}

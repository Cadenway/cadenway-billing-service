import type { PlanOffer } from '../../../../../domain/value-objects/catalog/plan-offer.value-object.js';
import type { PlanPrice } from '../../../../models/catalog/plan-price.model.js';

/** The plan catalog, from the smallest to the largest plan. */
export interface ListBillingPlansOutput {
  // #region Properties
  /** Every plan with its prices and default Checkout interval. */
  readonly plans: readonly (PlanOffer & {
    readonly prices: readonly (PlanPrice & { readonly monthlyUnitAmountMinorUnits: number })[];
    readonly defaultCheckoutInterval: 'month' | 'year' | null;
  })[];
  // #endregion
}

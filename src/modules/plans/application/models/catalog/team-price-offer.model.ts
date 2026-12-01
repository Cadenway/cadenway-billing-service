import type { PlanPrice } from './plan-price.model.js';

/** An offered Team price with the Stripe identifier that stays inside Billing. */
export interface TeamPriceOffer {
  // #region Properties
  /** Stripe Price identifier, never returned to callers of the catalog. */
  readonly priceId: string;

  /** Price as Stripe currently describes it. */
  readonly price: PlanPrice;

  /** Whether this is the configured Checkout price. */
  readonly checkoutDefault: boolean;
  // #endregion
}

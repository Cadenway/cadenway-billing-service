import type { PlanPrice } from '../../../../models/catalog/plan-price.model.js';

/** Reads configured Stripe Prices outside any database transaction. */
export interface PlanPriceReader {
  // #region Properties
  /**
   * Returns the price when it is active, recurring, licensed per seat and billed every single
   * month or year; `null` when Stripe describes it otherwise. Throws when Stripe cannot answer
   * and no recently read value is available.
   */
  readonly read: (priceId: string) => Promise<PlanPrice | null>;
  // #endregion
}

import { monthlyUnitAmount } from '../../../../../domain/policies/catalog/monthly-unit-amount.policy.js';
import { PLAN_CATALOG } from '../../../../../domain/value-objects/catalog/plan-catalog.value-object.js';
import type { TeamPriceSettings } from '../../../../models/catalog/team-price-settings.model.js';
import type { PlanPriceReader } from '../../../../ports/outbound/providers/catalog/plan-price-reader.port.js';
import { readTeamPriceOffers } from '../../../../services/catalog/read-team-price-offers.service.js';
import type { ListBillingPlansOutput } from './list-billing-plans.output.js';

/**
 * Lists the plans with their published limits, features and the active Team prices read from
 * Stripe. The catalog holds no organization data. Throws when a configured price cannot be
 * established, so the caller answers `503 billing.unavailable`.
 */
export class ListBillingPlans {
  // #region Constructor
  /** Receives the Stripe Price reader and the configured Team prices. */
  public constructor(
    private readonly prices: PlanPriceReader,
    private readonly settings: TeamPriceSettings,
  ) {}
  // #endregion

  // #region Methods
  /** Returns Free, Team and Enterprise; only Team carries prices. */
  public async execute(): Promise<ListBillingPlansOutput> {
    const offers = await readTeamPriceOffers(this.prices, this.settings);
    const checkout = offers.find((offer) => offer.checkoutDefault);
    return {
      plans: PLAN_CATALOG.map((plan) => {
        if (plan.plan !== 'team') return { ...plan, prices: [], defaultCheckoutInterval: null };
        return {
          ...plan,
          prices: offers.map(({ price }) => ({
            ...price,
            monthlyUnitAmountMinorUnits: monthlyUnitAmount(
              price.interval,
              price.unitAmountMinorUnits,
            ),
          })),
          defaultCheckoutInterval: checkout?.price.interval ?? null,
        };
      }),
    };
  }
  // #endregion
}

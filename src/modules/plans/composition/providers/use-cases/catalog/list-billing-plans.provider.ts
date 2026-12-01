import { CONFIG } from '@cadenway/nest-common';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import type { PlanPriceReader } from '../../../../application/ports/outbound/providers/catalog/plan-price-reader.port.js';
import { ListBillingPlans } from '../../../../application/use-cases/queries/catalog/list-billing-plans/list-billing-plans.use-case.js';
import { ResolveTeamPrice } from '../../../../application/use-cases/queries/catalog/resolve-team-price/resolve-team-price.use-case.js';
import type { TeamPriceSettings } from '../../../../application/models/catalog/team-price-settings.model.js';
import { PLAN_PRICE_READER } from '../../../tokens/catalog/plan-price-reader.token.js';

/** Collects the offered Team prices: monthly, yearly and the Checkout price. */
function teamPriceSettings(config: AppConfig): TeamPriceSettings {
  const offered = [
    config.BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID,
    config.BILLING_STRIPE_TEAM_YEARLY_PRICE_ID,
    config.BILLING_STRIPE_CHECKOUT_PRICE_ID,
  ].filter((priceId): priceId is string => priceId !== undefined);
  return {
    offeredPriceIds: [...new Set(offered)],
    checkoutPriceId: config.BILLING_STRIPE_CHECKOUT_PRICE_ID,
  };
}

/** Binds the catalog query to the shared price reader. */
export const listBillingPlansProvider: FactoryProvider<ListBillingPlans> = {
  provide: ListBillingPlans,
  inject: [CONFIG, PLAN_PRICE_READER],
  useFactory: (config: AppConfig, reader: PlanPriceReader): ListBillingPlans =>
    new ListBillingPlans(reader, teamPriceSettings(config)),
};

/** Binds the Checkout price lookup to the same reader and settings as the catalog. */
export const resolveTeamPriceProvider: FactoryProvider<ResolveTeamPrice> = {
  provide: ResolveTeamPrice,
  inject: [CONFIG, PLAN_PRICE_READER],
  useFactory: (config: AppConfig, reader: PlanPriceReader): ResolveTeamPrice =>
    new ResolveTeamPrice(reader, teamPriceSettings(config)),
};

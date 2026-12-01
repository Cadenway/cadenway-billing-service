import { Module } from '@nestjs/common';

import { ResolveTeamPrice } from './application/use-cases/queries/catalog/resolve-team-price/resolve-team-price.use-case.js';
import { GetFreePlan } from './application/use-cases/queries/limits/get-free-plan/get-free-plan.use-case.js';
import { planPriceReaderProvider } from './composition/providers/adapters/catalog/plan-price-reader.provider.js';
import {
  listBillingPlansProvider,
  resolveTeamPriceProvider,
} from './composition/providers/use-cases/catalog/list-billing-plans.provider.js';
import { getFreePlanProvider } from './composition/providers/use-cases/limits/get-free-plan.provider.js';
import { BillingPlansController } from './presentation/http/controllers/catalog/billing-plans.controller.js';

/** Owns the included limits, the catalog and the offered prices of Billing plans. See `MODULE.md`. */
@Module({
  controllers: [BillingPlansController],
  providers: [
    getFreePlanProvider,
    planPriceReaderProvider,
    listBillingPlansProvider,
    resolveTeamPriceProvider,
  ],
  exports: [GetFreePlan, ResolveTeamPrice],
})
export class PlansModule {}

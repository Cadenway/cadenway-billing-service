import { Module } from '@nestjs/common';

import { GetMonthlyAllowances } from './application/use-cases/queries/catalog/get-monthly-allowances/get-monthly-allowances.use-case.js';
import { ResolveTeamPrice } from './application/use-cases/queries/catalog/resolve-team-price/resolve-team-price.use-case.js';
import { GetFreePlan } from './application/use-cases/queries/limits/get-free-plan/get-free-plan.use-case.js';
import { planPriceReaderProvider } from './composition/providers/adapters/catalog/plan-price-reader.provider.js';
import {
  listBillingPlansProvider,
  resolveTeamPriceProvider,
} from './composition/providers/use-cases/catalog/list-billing-plans.provider.js';
import { getMonthlyAllowancesProvider } from './composition/providers/use-cases/catalog/get-monthly-allowances.provider.js';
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
    getMonthlyAllowancesProvider,
  ],
  exports: [GetFreePlan, ResolveTeamPrice, GetMonthlyAllowances],
})
export class PlansModule {}

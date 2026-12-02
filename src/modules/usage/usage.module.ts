import { Module } from '@nestjs/common';

import { GetMeasuredUsage } from './application/use-cases/queries/usage/get-measured-usage/get-measured-usage.use-case.js';
import { PaymentsModule } from '../payments/payments.module.js';
import { PlansModule } from '../plans/plans.module.js';
import { TombstonesModule } from '../tombstones/tombstones.module.js';
import { EraseOrganizationUsage } from './application/use-cases/commands/erasure/erase-organization-usage/erase-organization-usage.use-case.js';
import { eraseOrganizationUsageProvider } from './composition/providers/use-cases/erasure/erase-organization-usage.provider.js';
import { monthlyUsageEventsProvider } from './composition/providers/adapters/messaging/monthly-usage-events.provider.js';
import { usageObservationProviders } from './composition/providers/adapters/messaging/usage-observation.provider.js';
import { freeLimitsMigrationWorkerProvider } from './composition/providers/adapters/workers/free-limits-migration-worker.provider.js';
import { monthlyThresholdWorkerProvider } from './composition/providers/adapters/workers/monthly-threshold-worker.provider.js';
import { usageRebuildProvider } from './composition/providers/adapters/rebuild/usage-rebuild.provider.js';
import { verifiedUsageReaderProvider } from './composition/providers/adapters/usage/verified-usage-reader.provider.js';
import { getBillingSubscriptionProvider } from './composition/providers/use-cases/subscription/get-billing-subscription.provider.js';
import {
  getBillingSubscriptionDetailsProvider,
  scheduleReturnToFreeProvider,
} from './composition/providers/use-cases/subscription/subscription-details.provider.js';
import { getBillingQuotaStatusProvider } from './composition/providers/use-cases/monthly/get-billing-quota-status.provider.js';
import { getMonthlyUsageProvider } from './composition/providers/use-cases/monthly/get-monthly-usage.provider.js';
import { getMeasuredUsageProvider } from './composition/providers/use-cases/usage/get-measured-usage.provider.js';
import { BillingQuotaStatusController } from './presentation/http/controllers/monthly/billing-quota-status.controller.js';
import { BillingUsageController } from './presentation/http/controllers/monthly/billing-usage.controller.js';
import { BillingSubscriptionDetailsController } from './presentation/http/controllers/subscription/billing-subscription-details.controller.js';
import { BillingSubscriptionController } from './presentation/http/controllers/subscription/billing-subscription.controller.js';

/** Owns the measurement and assessment of Billing quota usage. See `MODULE.md`. */
@Module({
  imports: [PaymentsModule, PlansModule, TombstonesModule],
  controllers: [
    BillingSubscriptionController,
    BillingSubscriptionDetailsController,
    BillingUsageController,
    BillingQuotaStatusController,
  ],
  providers: [
    verifiedUsageReaderProvider,
    getBillingSubscriptionProvider,
    getBillingSubscriptionDetailsProvider,
    scheduleReturnToFreeProvider,
    getMeasuredUsageProvider,
    ...usageObservationProviders,
    usageRebuildProvider,
    freeLimitsMigrationWorkerProvider,
    getMonthlyUsageProvider,
    getBillingQuotaStatusProvider,
    monthlyUsageEventsProvider,
    monthlyThresholdWorkerProvider,
    eraseOrganizationUsageProvider,
  ],
  exports: [GetMeasuredUsage, EraseOrganizationUsage],
})
export class UsageModule {}

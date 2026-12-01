import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module.js';
import { usageObservationProviders } from './composition/providers/adapters/messaging/usage-observation.provider.js';
import { usageRebuildProvider } from './composition/providers/adapters/rebuild/usage-rebuild.provider.js';
import { verifiedUsageReaderProvider } from './composition/providers/adapters/usage/verified-usage-reader.provider.js';
import { getBillingSubscriptionProvider } from './composition/providers/use-cases/subscription/get-billing-subscription.provider.js';
import {
  getBillingSubscriptionDetailsProvider,
  scheduleReturnToFreeProvider,
} from './composition/providers/use-cases/subscription/subscription-details.provider.js';
import { BillingSubscriptionDetailsController } from './presentation/http/controllers/subscription/billing-subscription-details.controller.js';
import { BillingSubscriptionController } from './presentation/http/controllers/subscription/billing-subscription.controller.js';

/** Owns the measurement and assessment of Billing quota usage. See `MODULE.md`. */
@Module({
  imports: [PaymentsModule],
  controllers: [BillingSubscriptionController, BillingSubscriptionDetailsController],
  providers: [
    verifiedUsageReaderProvider,
    getBillingSubscriptionProvider,
    getBillingSubscriptionDetailsProvider,
    scheduleReturnToFreeProvider,
    ...usageObservationProviders,
    usageRebuildProvider,
  ],
})
export class UsageModule {}

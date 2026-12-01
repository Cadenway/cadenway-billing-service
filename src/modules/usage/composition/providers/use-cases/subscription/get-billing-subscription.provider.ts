import { CONFIG } from '@cadenway/nest-common';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetBillingEntitlement } from '../../../../../payments/public/subscriptions/get-billing-entitlement.js';
import type { ActiveUsageReader } from '../../../../application/ports/outbound/persistence/usage/active-usage-reader.port.js';
import { GetBillingSubscription } from '../../../../application/use-cases/queries/subscription/get-billing-subscription/get-billing-subscription.use-case.js';
import { VERIFIED_USAGE_READER } from '../../../tokens/usage/verified-usage-reader.token.js';

/** Binds the committed entitlement and verifies live delivery before serving usage. */
export const getBillingSubscriptionProvider: FactoryProvider<GetBillingSubscription> = {
  provide: GetBillingSubscription,
  inject: [VERIFIED_USAGE_READER, GetBillingEntitlement, CONFIG],
  useFactory: (
    usage: ActiveUsageReader,
    entitlement: GetBillingEntitlement,
    config: AppConfig,
  ): GetBillingSubscription =>
    new GetBillingSubscription(
      usage,
      config.BILLING_USAGE_ENABLED
        ? (organizationId) => entitlement.execute({ organizationId })
        : null,
    ),
};

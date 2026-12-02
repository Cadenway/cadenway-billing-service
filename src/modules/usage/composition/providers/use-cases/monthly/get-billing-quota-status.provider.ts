import type { FactoryProvider } from '@nestjs/common';

import { GetBillingQuotaStatus } from '../../../../application/use-cases/queries/monthly/get-billing-quota-status/get-billing-quota-status.use-case.js';
import { GetMonthlyUsage } from '../../../../application/use-cases/queries/monthly/get-monthly-usage/get-monthly-usage.use-case.js';

/**
 * Binds the quota status to the monthly usage query, so it reads the same counters, generation
 * and allowances as `getBillingUsageInternal` and is unavailable under the same conditions.
 */
export const getBillingQuotaStatusProvider: FactoryProvider<GetBillingQuotaStatus> = {
  provide: GetBillingQuotaStatus,
  inject: [GetMonthlyUsage],
  useFactory: (usage: GetMonthlyUsage): GetBillingQuotaStatus =>
    new GetBillingQuotaStatus(usage, () => new Date()),
};

import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import { GetBillingEntitlement } from '../../../../../payments/public/subscriptions/get-billing-entitlement.js';
import { GetMonthlyAllowances } from '../../../../../plans/public/catalog/get-monthly-allowances.js';
import { GetMonthlyUsage } from '../../../../application/use-cases/queries/monthly/get-monthly-usage/get-monthly-usage.use-case.js';
import { DrizzleMonthlyUsageRepository } from '../../../../infrastructure/persistence/drizzle/repositories/monthly/drizzle-monthly-usage.repository.js';

/**
 * Binds the monthly counters to the current plan of the committed Payments entitlement and the
 * allowances of the plan catalog. The read does not depend on the metering flags: counters recorded
 * before a flag was turned off stay readable.
 */
export const getMonthlyUsageProvider: FactoryProvider<GetMonthlyUsage> = {
  provide: GetMonthlyUsage,
  inject: [TenantTransactionRunner, GetBillingEntitlement, GetMonthlyAllowances],
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    entitlement: GetBillingEntitlement,
    allowances: GetMonthlyAllowances,
  ): GetMonthlyUsage =>
    new GetMonthlyUsage(
      new DrizzleMonthlyUsageRepository(tenant),
      {
        read: async (organizationId) => {
          const { plan } = await entitlement.execute({ organizationId });
          return allowances.execute({ plan });
        },
      },
      () => new Date(),
    ),
};

import { CONFIG } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import { EventConsumers } from '@cadenway/nest-messaging';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetBillingEntitlement } from '../../../../../payments/public/subscriptions/get-billing-entitlement.js';
import { GetMonthlyAllowances } from '../../../../../plans/public/catalog/get-monthly-allowances.js';
import { CheckOrganizationDeleted } from '../../../../../tombstones/public/tombstones/check-organization-deleted.js';
import { RecordMonthlyUsage } from '../../../../application/use-cases/commands/monthly/record-monthly-usage/record-monthly-usage.use-case.js';
import { StartMonthlyMetering } from '../../../../application/use-cases/commands/monthly/start-monthly-metering/start-monthly-metering.use-case.js';
import { DrizzleMeteringStartRepository } from '../../../../infrastructure/persistence/drizzle/repositories/monthly/drizzle-metering-start.repository.js';
import { DrizzleMonthlyUsageUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/monthly/drizzle-monthly-usage.unit-of-work.js';
import { MonthlyUsageEventsHandler } from '../../../../presentation/messaging/handlers/monthly/monthly-usage-events.handler.js';

/**
 * Registers the monthly counter durables that the metering flags enable. With threshold v2, each
 * increment reads the allowance of the current plan in its receipt transaction to detect crossings.
 */
export const monthlyUsageEventsProvider: FactoryProvider<MonthlyUsageEventsHandler> = {
  provide: MonthlyUsageEventsHandler,
  inject: [
    EventConsumers,
    TenantTransactionRunner,
    SystemTransactionRunner,
    GetBillingEntitlement,
    GetMonthlyAllowances,
    CheckOrganizationDeleted,
    CONFIG,
  ],
  useFactory: (
    consumers: EventConsumers,
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
    entitlement: GetBillingEntitlement,
    allowances: GetMonthlyAllowances,
    deleted: CheckOrganizationDeleted,
    config: AppConfig,
  ): MonthlyUsageEventsHandler =>
    new MonthlyUsageEventsHandler(
      consumers,
      new RecordMonthlyUsage(
        new DrizzleMonthlyUsageUnitOfWork(tenant),
        config.BILLING_QUOTA_THRESHOLD_V2_ENABLED
          ? {
              read: async (organizationId) => {
                const { plan } = await entitlement.execute({ organizationId });
                return allowances.execute({ plan });
              },
            }
          : null,
        { isDeleted: (organizationId) => deleted.execute({ organizationId }) },
      ),
      new StartMonthlyMetering(new DrizzleMeteringStartRepository(system)),
      {
        apiUsage: config.BILLING_API_USAGE_METERING_ENABLED,
        automationRuns: config.BILLING_AUTOMATION_RUN_METERING_ENABLED,
      },
    ),
};

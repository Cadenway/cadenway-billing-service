import { CONFIG } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import { EventConsumers } from '@cadenway/nest-messaging';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetBillingEntitlement } from '../../../../../payments/public/subscriptions/get-billing-entitlement.js';
import { GetMonthlyAllowances } from '../../../../../plans/public/catalog/get-monthly-allowances.js';
import { GetMonthlyUsage } from '../../../../application/use-cases/queries/monthly/get-monthly-usage/get-monthly-usage.use-case.js';
import { JetStreamMeteringDurableAdapter } from '../../../../infrastructure/adapters/jetstream/jetstream-metering-durable.adapter.js';
import { DrizzleMeteringStartRepository } from '../../../../infrastructure/persistence/drizzle/repositories/monthly/drizzle-metering-start.repository.js';
import { DrizzleMonthlyUsageRepository } from '../../../../infrastructure/persistence/drizzle/repositories/monthly/drizzle-monthly-usage.repository.js';
import {
  countApiUsageHandlerName,
  countAutomationRunsHandlerName,
} from '../../../../presentation/messaging/handlers/monthly/monthly-usage-events.handler.js';

/**
 * Binds the monthly counters to the current plan of the committed Payments entitlement and the
 * allowances of the plan catalog. Each read checks the identity of the registered durables, reused
 * for 30 seconds per metric, and starts a new generation when a metric's durable was created
 * later; a stale cached identity is ignored. A disabled metering flag makes the read unavailable.
 */
export const getMonthlyUsageProvider: FactoryProvider<GetMonthlyUsage> = {
  provide: GetMonthlyUsage,
  inject: [
    TenantTransactionRunner,
    SystemTransactionRunner,
    EventConsumers,
    GetBillingEntitlement,
    GetMonthlyAllowances,
    CONFIG,
  ],
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
    consumers: EventConsumers,
    entitlement: GetBillingEntitlement,
    allowances: GetMonthlyAllowances,
    config: AppConfig,
  ): GetMonthlyUsage =>
    new GetMonthlyUsage(
      new DrizzleMonthlyUsageRepository(tenant),
      {
        read: async (organizationId) => {
          const { plan } = await entitlement.execute({ organizationId });
          return allowances.execute({ plan });
        },
      },
      new JetStreamMeteringDurableAdapter(consumers, {
        'api-calls': countApiUsageHandlerName,
        'automation-runs': countAutomationRunsHandlerName,
      }),
      new DrizzleMeteringStartRepository(system),
      {
        apiCalls: config.BILLING_API_USAGE_METERING_ENABLED,
        automationRuns: config.BILLING_AUTOMATION_RUN_METERING_ENABLED,
      },
      () => new Date(),
    ),
};

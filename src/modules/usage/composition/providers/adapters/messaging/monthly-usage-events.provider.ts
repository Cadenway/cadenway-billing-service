import { CONFIG } from '@cadenway/nest-common';
import { SystemTransactionRunner, TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import { EventConsumers } from '@cadenway/nest-messaging';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { RecordMonthlyUsage } from '../../../../application/use-cases/commands/monthly/record-monthly-usage/record-monthly-usage.use-case.js';
import { StartMonthlyMetering } from '../../../../application/use-cases/commands/monthly/start-monthly-metering/start-monthly-metering.use-case.js';
import { DrizzleMeteringStartRepository } from '../../../../infrastructure/persistence/drizzle/repositories/monthly/drizzle-metering-start.repository.js';
import { DrizzleMonthlyUsageRepository } from '../../../../infrastructure/persistence/drizzle/repositories/monthly/drizzle-monthly-usage.repository.js';
import { MonthlyUsageEventsHandler } from '../../../../presentation/messaging/handlers/monthly/monthly-usage-events.handler.js';

/** Registers the monthly counter durables that the metering flags enable. */
export const monthlyUsageEventsProvider: FactoryProvider<MonthlyUsageEventsHandler> = {
  provide: MonthlyUsageEventsHandler,
  inject: [EventConsumers, TenantTransactionRunner, SystemTransactionRunner, CONFIG],
  useFactory: (
    consumers: EventConsumers,
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
    config: AppConfig,
  ): MonthlyUsageEventsHandler =>
    new MonthlyUsageEventsHandler(
      consumers,
      new RecordMonthlyUsage(new DrizzleMonthlyUsageRepository(tenant)),
      new StartMonthlyMetering(new DrizzleMeteringStartRepository(system)),
      {
        apiUsage: config.BILLING_API_USAGE_METERING_ENABLED,
        automationRuns: config.BILLING_AUTOMATION_RUN_METERING_ENABLED,
      },
    ),
};

import { CONFIG, PinoLogger, runWithOrganizationContext } from '@cadenway/nest-common';
import {
  SystemTransactionRunner,
  TenantTransactionRunner,
  type DatabaseSchema,
} from '@cadenway/nest-common/database';
import { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { ConfirmMonthlyThresholds } from '../../../../application/use-cases/commands/monthly/confirm-monthly-thresholds/confirm-monthly-thresholds.use-case.js';
import { MonthlyThresholdWorker } from '../../../../infrastructure/adapters/workers/monthly-threshold-worker.adapter.js';
import { QuotaThresholdOutbox } from '../../../../infrastructure/messaging/outbox/quotas/quota-threshold-outbox.adapter.js';
import { DrizzlePendingMonthlyThresholdRepository } from '../../../../infrastructure/persistence/drizzle/repositories/monthly/drizzle-pending-monthly-threshold.repository.js';
import { DrizzleMonthlyThresholdUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/monthly/drizzle-monthly-threshold.unit-of-work.js';

/** Runs the Billing system actor in the given organization, or across them with `null`. */
function asBilling<T>(organizationId: string | null, work: () => Promise<T>): Promise<T> {
  return runWithOrganizationContext(
    { organizationId, actor: { type: 'system', id: 'billing-service' }, role: null, scopes: [] },
    work,
  );
}

/**
 * Starts the confirmation of pending monthly crossings only while threshold v2 is enabled. The
 * pending list is read across organizations in a system transaction; each crossing is confirmed
 * as the Billing system actor in its own organization's tenant transaction.
 */
export const monthlyThresholdWorkerProvider: FactoryProvider<MonthlyThresholdWorker | null> = {
  provide: MonthlyThresholdWorker,
  inject: [CONFIG, TenantTransactionRunner, SystemTransactionRunner, OutboxWriter, PinoLogger],
  useFactory: (
    config: AppConfig,
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
    outbox: OutboxWriter,
    logger: PinoLogger,
  ): MonthlyThresholdWorker | null => {
    if (!config.BILLING_QUOTA_THRESHOLD_V2_ENABLED) return null;
    const writer = new QuotaThresholdOutbox(outbox, true);
    const pending = new DrizzlePendingMonthlyThresholdRepository(system);
    const unitOfWork = new DrizzleMonthlyThresholdUnitOfWork(tenant, (scope, id, version, fact) =>
      writer.appendMonthly(scope, id, version, fact),
    );
    const confirm = new ConfirmMonthlyThresholds(
      { list: (limit) => asBilling(null, () => pending.list(limit)) },
      {
        run: (organizationId, work) =>
          asBilling(organizationId, () => unitOfWork.run(organizationId, work)),
      },
    );
    return new MonthlyThresholdWorker(() => confirm.execute(), logger);
  },
};

import { PinoLogger, runWithOrganizationContext } from '@cadenway/nest-common';
import { SystemTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import { MigrateFreeEntitlement } from '../../../../../payments/public/subscriptions/migrate-free-entitlement.js';
import { MigrateFreeLimits } from '../../../../application/use-cases/commands/plans/migrate-free-limits/migrate-free-limits.use-case.js';
import { FreeLimitsMigrationWorker } from '../../../../infrastructure/adapters/workers/free-limits-migration-worker.adapter.js';
import { DrizzleUsageOrganizationRoster } from '../../../../infrastructure/persistence/drizzle/repositories/organizations/drizzle-usage-organization-roster.repository.js';

/** Runs the Billing system actor in the given organization, or across them with `null`. */
function asBilling<T>(organizationId: string | null, work: () => Promise<T>): Promise<T> {
  return runWithOrganizationContext(
    { organizationId, actor: { type: 'system', id: 'billing-service' }, role: null, scopes: [] },
    work,
  );
}

/** Starts the migration worker only while Payments enables the Free limits migration. */
export const freeLimitsMigrationWorkerProvider: FactoryProvider<FreeLimitsMigrationWorker | null> =
  {
    provide: FreeLimitsMigrationWorker,
    inject: [MigrateFreeEntitlement, SystemTransactionRunner, PinoLogger],
    useFactory: (
      migration: MigrateFreeEntitlement | null,
      system: SystemTransactionRunner<DatabaseSchema>,
      logger: PinoLogger,
    ): FreeLimitsMigrationWorker | null => {
      if (migration === null) return null;
      const roster = new DrizzleUsageOrganizationRoster(system);
      const useCase = new MigrateFreeLimits(
        { page: (after, limit) => asBilling(null, () => roster.page(after, limit)) },
        {
          migrate: (organizationId) =>
            asBilling(organizationId, () => migration.execute({ organizationId })),
        },
      );
      return new FreeLimitsMigrationWorker(() => useCase.execute(), logger);
    },
  };

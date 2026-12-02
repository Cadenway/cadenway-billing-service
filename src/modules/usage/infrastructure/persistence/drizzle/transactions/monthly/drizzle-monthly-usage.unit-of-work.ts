import type { DatabaseSchema, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { eq, sql } from 'drizzle-orm';

import type { MonthlyUsageTransaction } from '../../../../../application/ports/outbound/transactions/monthly/monthly-usage-transaction.port.js';
import type { MonthlyUsageUnitOfWork } from '../../../../../application/ports/outbound/transactions/monthly/monthly-usage-unit-of-work.port.js';
import {
  usageMeteringStarts,
  usagePeriodCounters,
} from '../../schemas/monthly/monthly-usage.schema.js';

/** Runs monthly counter writes on the kit's tenant transaction. */
export class DrizzleMonthlyUsageUnitOfWork implements MonthlyUsageUnitOfWork {
  // #region Constructor
  /** Receives the runner that joins the kit's receipt transaction when one is open. */
  public constructor(private readonly tenant: TenantTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Joins the enclosing receipt transaction or starts the tenant transaction. */
  public run<T>(
    organizationId: string,
    work: (transaction: MonthlyUsageTransaction) => Promise<T>,
  ): Promise<T> {
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('Monthly usage organization does not match its tenant scope.');
      }
      return work({
        lockStart: async (metric) => {
          // A shared lock: increments run concurrently, a new generation's update waits.
          const [row] = await scope.db
            .select({ startedAt: usageMeteringStarts.startedAt })
            .from(usageMeteringStarts)
            .where(eq(usageMeteringStarts.metric, metric))
            .for('share');
          return row?.startedAt ?? null;
        },
        add: async (metric, periodStart, generationStart, units) => {
          await scope.db
            .insert(usagePeriodCounters)
            .values({ organizationId, metric, periodStart, generationStart, used: units })
            .onConflictDoUpdate({
              target: [
                usagePeriodCounters.organizationId,
                usagePeriodCounters.periodStart,
                usagePeriodCounters.metric,
                usagePeriodCounters.generationStart,
              ],
              set: {
                used: sql`${usagePeriodCounters.used} + excluded.used`,
                version: sql`${usagePeriodCounters.version} + 1`,
                updatedAt: sql`now()`,
              },
            });
        },
      });
    });
  }
  // #endregion
}

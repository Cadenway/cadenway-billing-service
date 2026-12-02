import type {
  DatabaseSchema,
  TenantTransactionRunner,
  TransactionScope,
} from '@cadenway/nest-common/database';
import { and, eq, isNull, sql } from 'drizzle-orm';

import type { MonthlyThresholdTransaction } from '../../../../../application/ports/outbound/transactions/monthly/monthly-threshold-transaction.port.js';
import type { MonthlyThresholdUnitOfWork } from '../../../../../application/ports/outbound/transactions/monthly/monthly-threshold-unit-of-work.port.js';
import type { MonthlyQuotaThresholdReached } from '../../../../../domain/events/quotas/monthly-quota-threshold-reached.event.js';
import {
  usageMonthlyThresholds,
  usagePeriodCounters,
} from '../../schemas/monthly/monthly-usage.schema.js';

/** Appends a confirmed monthly crossing to the outbox of the given transaction. */
export type MonthlyThresholdAppend = (
  scope: TransactionScope<DatabaseSchema>,
  organizationId: string,
  version: number,
  fact: MonthlyQuotaThresholdReached,
) => Promise<void>;

/** Confirms a pending monthly crossing in its organization's tenant transaction. */
export class DrizzleMonthlyThresholdUnitOfWork implements MonthlyThresholdUnitOfWork {
  // #region Constructor
  /** Receives the tenant runner and the outbox append bound to the same transaction. */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly append: MonthlyThresholdAppend,
  ) {}
  // #endregion

  // #region Methods
  /** Runs the confirmation in the organization's tenant transaction. */
  public run<T>(
    organizationId: string,
    work: (transaction: MonthlyThresholdTransaction) => Promise<T>,
  ): Promise<T> {
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('Monthly threshold organization does not match its tenant scope.');
      }
      const month = (metric: string, periodStart: Date) =>
        and(
          eq(usageMonthlyThresholds.organizationId, organizationId),
          eq(usageMonthlyThresholds.metric, metric),
          eq(usageMonthlyThresholds.periodStart, periodStart),
        );
      return work({
        lockPending: async (metric, periodStart) => {
          const [row] = await scope.db
            .select({
              generationStart: usageMonthlyThresholds.generationStart,
              limit: usageMonthlyThresholds.quotaLimit,
              eventVersion: usageMonthlyThresholds.eventVersion,
              confirmedAt: usageMonthlyThresholds.confirmedAt,
            })
            .from(usageMonthlyThresholds)
            .where(month(metric, periodStart))
            .for('update');
          // Absent, or already confirmed by another replica.
          if (row?.confirmedAt !== null) return null;
          if (!Number.isSafeInteger(row.limit) || !Number.isSafeInteger(row.eventVersion)) {
            throw new Error('A stored monthly threshold is invalid.');
          }
          return {
            generationStart: row.generationStart,
            limit: row.limit,
            eventVersion: row.eventVersion,
          };
        },
        counter: async (metric, periodStart, generationStart) => {
          const [row] = await scope.db
            .select({ used: usagePeriodCounters.used })
            .from(usagePeriodCounters)
            .where(
              and(
                eq(usagePeriodCounters.organizationId, organizationId),
                eq(usagePeriodCounters.periodStart, periodStart),
                eq(usagePeriodCounters.metric, metric),
                eq(usagePeriodCounters.generationStart, generationStart),
              ),
            );
          const used = row?.used ?? 0;
          if (!Number.isSafeInteger(used) || used < 0) {
            throw new Error('A monthly usage counter is invalid.');
          }
          return used;
        },
        publish: (version, fact) => this.append(scope, organizationId, version, fact),
        settle: async (metric, periodStart, outcome) => {
          const pending = and(
            month(metric, periodStart),
            isNull(usageMonthlyThresholds.confirmedAt),
          );
          const settled =
            outcome === 'confirmed'
              ? await scope.db
                  .update(usageMonthlyThresholds)
                  .set({ confirmedAt: sql`now()`, updatedAt: sql`now()` })
                  .where(pending)
                  .returning({ metric: usageMonthlyThresholds.metric })
              : await scope.db
                  .delete(usageMonthlyThresholds)
                  .where(pending)
                  .returning({ metric: usageMonthlyThresholds.metric });
          if (settled.length !== 1) throw new Error('The monthly threshold was not pending.');
        },
      });
    });
  }
  // #endregion
}

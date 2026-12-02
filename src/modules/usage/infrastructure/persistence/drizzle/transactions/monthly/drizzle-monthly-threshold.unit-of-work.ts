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
      const crossing = (metric: string, eventVersion: number) =>
        and(
          eq(usageMonthlyThresholds.organizationId, organizationId),
          eq(usageMonthlyThresholds.metric, metric),
          eq(usageMonthlyThresholds.eventVersion, eventVersion),
        );
      const pending = (metric: string, eventVersion: number) =>
        and(crossing(metric, eventVersion), isNull(usageMonthlyThresholds.confirmedAt));
      return work({
        lockPending: async (metric, eventVersion) => {
          const [row] = await scope.db
            .select({
              periodStart: usageMonthlyThresholds.periodStart,
              generationStart: usageMonthlyThresholds.generationStart,
              limit: usageMonthlyThresholds.quotaLimit,
            })
            .from(usageMonthlyThresholds)
            .where(pending(metric, eventVersion))
            .for('update');
          // Absent, or already confirmed by another replica.
          if (row === undefined) return null;
          if (!Number.isSafeInteger(row.limit)) {
            throw new Error('A stored monthly threshold is invalid.');
          }
          return row;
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
        settle: async (metric, eventVersion, outcome) => {
          const settled =
            outcome === 'confirmed'
              ? await scope.db
                  .update(usageMonthlyThresholds)
                  .set({ confirmedAt: sql`now()`, updatedAt: sql`now()` })
                  .where(pending(metric, eventVersion))
                  .returning({ metric: usageMonthlyThresholds.metric })
              : await scope.db
                  .delete(usageMonthlyThresholds)
                  .where(pending(metric, eventVersion))
                  .returning({ metric: usageMonthlyThresholds.metric });
          if (settled.length !== 1) throw new Error('The monthly threshold was not pending.');
        },
        postpone: async (metric, eventVersion) => {
          // 10 seconds after the first failure, doubling up to one hour.
          await scope.db
            .update(usageMonthlyThresholds)
            .set({
              attempts: sql`${usageMonthlyThresholds.attempts} + 1`,
              nextAttemptAt: sql`now() + make_interval(secs => least(3600, 10 * power(2, least(${usageMonthlyThresholds.attempts}, 9))))`,
              updatedAt: sql`now()`,
            })
            .where(pending(metric, eventVersion));
        },
      });
    });
  }
  // #endregion
}

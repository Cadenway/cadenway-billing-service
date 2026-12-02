import type { DatabaseSchema, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { eq, sql } from 'drizzle-orm';

import type { MonthlyUsageTransaction } from '../../../../../application/ports/outbound/transactions/monthly/monthly-usage-transaction.port.js';
import type { MonthlyUsageUnitOfWork } from '../../../../../application/ports/outbound/transactions/monthly/monthly-usage-unit-of-work.port.js';
import {
  usageMeteringStarts,
  usageMonthlyThresholds,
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
          const [row] = await scope.db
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
            })
            .returning({ used: usagePeriodCounters.used });
          if (row === undefined || !Number.isSafeInteger(row.used)) {
            throw new Error('The monthly usage counter could not be incremented.');
          }
          return row.used;
        },
        recordThreshold: async (fact, generationStart) => {
          // The next quota version of the metric. Two crossings of different months committing
          // at once would take the same version: the unique index refuses the later one and the
          // kit redelivers its event, which then takes the following version.
          const nextVersion = sql`(
            select coalesce(max(previous.event_version), 0) + 1
              from usage_monthly_thresholds as previous
             where previous.organization_id = ${organizationId}
               and previous.metric = ${fact.metric}
          )`;
          await scope.db
            .insert(usageMonthlyThresholds)
            .values({
              organizationId,
              metric: fact.metric,
              periodStart: fact.periodStart,
              generationStart,
              quotaLimit: fact.limit,
              eventVersion: nextVersion,
            })
            .onConflictDoUpdate({
              target: [
                usageMonthlyThresholds.organizationId,
                usageMonthlyThresholds.metric,
                usageMonthlyThresholds.periodStart,
              ],
              set: {
                generationStart: sql`excluded.generation_start`,
                quotaLimit: sql`excluded.quota_limit`,
                eventVersion: sql`excluded.event_version`,
                confirmedAt: null,
                updatedAt: sql`now()`,
              },
              // The month keeps its crossing unless a raised allowance was crossed.
              setWhere: sql`usage_monthly_thresholds.quota_limit < excluded.quota_limit`,
            });
        },
      });
    });
  }
  // #endregion
}

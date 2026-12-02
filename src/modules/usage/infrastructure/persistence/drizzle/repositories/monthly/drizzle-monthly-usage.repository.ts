import type { DatabaseSchema, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { and, eq } from 'drizzle-orm';

import type { MonthlyCounter } from '../../../../../application/models/monthly/monthly-counter.model.js';
import type { MonthlyUsageReader } from '../../../../../application/ports/outbound/persistence/monthly/monthly-usage-reader.port.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import {
  usageMeteringStarts,
  usagePeriodCounters,
} from '../../schemas/monthly/monthly-usage.schema.js';

const metrics: readonly MonthlyMetric[] = ['api-calls', 'automation-runs'];

function isMonthlyMetric(value: string): value is MonthlyMetric {
  return (metrics as readonly string[]).includes(value);
}

/** Reads the monthly counters and the metering starts in the signed organization's tenant transaction. */
export class DrizzleMonthlyUsageRepository implements MonthlyUsageReader {
  // #region Constructor
  /** Receives the tenant runner of the request context. */
  public constructor(private readonly tenant: TenantTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Reads the month's counters and the deployment's metering starts; a missing row counts zero. */
  public read(
    organizationId: string,
    periodStart: Date,
  ): Promise<Readonly<Record<MonthlyMetric, MonthlyCounter>>> {
    return this.tenant.run(
      async (scope) => {
        if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
          throw new Error('Monthly usage organization does not match its tenant scope.');
        }
        const counters = await scope.db
          .select({ metric: usagePeriodCounters.metric, used: usagePeriodCounters.used })
          .from(usagePeriodCounters)
          .where(
            and(
              eq(usagePeriodCounters.organizationId, organizationId),
              eq(usagePeriodCounters.periodStart, periodStart),
            ),
          );
        const starts = await scope.db.select().from(usageMeteringStarts);

        const used = new Map<MonthlyMetric, number>();
        for (const row of counters) {
          if (!isMonthlyMetric(row.metric) || !Number.isSafeInteger(row.used) || row.used < 0) {
            throw new Error('A monthly usage counter is invalid.');
          }
          used.set(row.metric, row.used);
        }
        const since = new Map<MonthlyMetric, Date>();
        for (const row of starts) {
          if (!isMonthlyMetric(row.metric)) throw new Error('A metering start is invalid.');
          since.set(row.metric, row.startedAt);
        }
        const counter = (metric: MonthlyMetric): MonthlyCounter => ({
          used: used.get(metric) ?? 0,
          measuredSince: since.get(metric) ?? null,
        });
        return { 'api-calls': counter('api-calls'), 'automation-runs': counter('automation-runs') };
      },
      { readOnly: true },
    );
  }
  // #endregion
}

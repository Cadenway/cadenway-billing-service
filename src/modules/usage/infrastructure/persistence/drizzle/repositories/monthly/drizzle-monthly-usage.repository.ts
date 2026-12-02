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

/** Reads each metric's current generation with its counter in the signed organization's scope. */
export class DrizzleMonthlyUsageRepository implements MonthlyUsageReader {
  // #region Constructor
  /** Receives the tenant runner of the request context. */
  public constructor(private readonly tenant: TenantTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /**
   * Reads, in one statement and so one snapshot, each metric's current generation start and the
   * organization's counter of that generation for the month at `periodStart`. Counters of earlier
   * generations are left out; a missing counter counts zero and a missing generation is null.
   */
  public read(
    organizationId: string,
    periodStart: Date,
  ): Promise<Readonly<Record<MonthlyMetric, MonthlyCounter>>> {
    return this.tenant.run(
      async (scope) => {
        if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
          throw new Error('Monthly usage organization does not match its tenant scope.');
        }
        const rows = await scope.db
          .select({
            metric: usageMeteringStarts.metric,
            startedAt: usageMeteringStarts.startedAt,
            used: usagePeriodCounters.used,
          })
          .from(usageMeteringStarts)
          .leftJoin(
            usagePeriodCounters,
            and(
              eq(usagePeriodCounters.organizationId, organizationId),
              eq(usagePeriodCounters.periodStart, periodStart),
              eq(usagePeriodCounters.metric, usageMeteringStarts.metric),
              eq(usagePeriodCounters.generationStart, usageMeteringStarts.startedAt),
            ),
          );

        const counters = new Map<MonthlyMetric, MonthlyCounter>();
        for (const row of rows) {
          const used = row.used ?? 0;
          if (!isMonthlyMetric(row.metric) || !Number.isSafeInteger(used) || used < 0) {
            throw new Error('A monthly usage counter is invalid.');
          }
          counters.set(row.metric, { used, measuredSince: row.startedAt });
        }
        const counter = (metric: MonthlyMetric): MonthlyCounter =>
          counters.get(metric) ?? { used: 0, measuredSince: null };
        return { 'api-calls': counter('api-calls'), 'automation-runs': counter('automation-runs') };
      },
      { readOnly: true },
    );
  }
  // #endregion
}

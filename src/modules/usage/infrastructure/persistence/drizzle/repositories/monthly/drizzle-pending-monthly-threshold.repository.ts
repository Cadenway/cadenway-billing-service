import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type SystemTransactionRunner,
} from '@cadenway/nest-common/database';
import { asc, isNull } from 'drizzle-orm';

import type { PendingMonthlyThreshold } from '../../../../../application/models/monthly/pending-monthly-threshold.model.js';
import type { PendingMonthlyThresholdReader } from '../../../../../application/ports/outbound/persistence/monthly/pending-monthly-threshold-reader.port.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import { usageMonthlyThresholds } from '../../schemas/monthly/monthly-usage.schema.js';

const metrics: readonly MonthlyMetric[] = ['api-calls', 'automation-runs'];

function isMonthlyMetric(value: string): value is MonthlyMetric {
  return (metrics as readonly string[]).includes(value);
}

/** Lists pending monthly crossings of every organization in a read-only system transaction. */
export class DrizzlePendingMonthlyThresholdRepository implements PendingMonthlyThresholdReader {
  // #region Constructor
  /** Receives the system runner. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Uses the partial index on pending rows, oldest first. */
  public list(limit: number): Promise<readonly PendingMonthlyThreshold[]> {
    assertNoActiveTransaction();
    return this.system.run(
      async (scope) => {
        const rows = await scope.db
          .select({
            organizationId: usageMonthlyThresholds.organizationId,
            metric: usageMonthlyThresholds.metric,
            periodStart: usageMonthlyThresholds.periodStart,
          })
          .from(usageMonthlyThresholds)
          .where(isNull(usageMonthlyThresholds.confirmedAt))
          .orderBy(asc(usageMonthlyThresholds.createdAt))
          .limit(limit);
        return rows.map(({ organizationId, metric, periodStart }): PendingMonthlyThreshold => {
          if (!isMonthlyMetric(metric)) throw new Error('A stored monthly threshold is invalid.');
          return { organizationId, metric, periodStart };
        });
      },
      { readOnly: true },
    );
  }
  // #endregion
}

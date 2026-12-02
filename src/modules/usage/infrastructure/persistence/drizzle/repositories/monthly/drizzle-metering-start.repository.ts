import type { DatabaseSchema, SystemTransactionRunner } from '@cadenway/nest-common/database';
import { eq } from 'drizzle-orm';

import type { MeteringStartRegistry } from '../../../../../application/ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import { usageMeteringStarts } from '../../schemas/monthly/monthly-usage.schema.js';

/** Keeps the first start of each metric's consumer, shared by every replica of the deployment. */
export class DrizzleMeteringStartRepository implements MeteringStartRegistry {
  // #region Constructor
  /** Receives the system runner: the start holds no organization data. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Inserts the database time once; concurrent replicas keep the first committed row. */
  public recordStart(metric: MonthlyMetric): Promise<Date> {
    return this.system.run(async (scope) => {
      await scope.db.insert(usageMeteringStarts).values({ metric }).onConflictDoNothing();
      const [row] = await scope.db
        .select({ startedAt: usageMeteringStarts.startedAt })
        .from(usageMeteringStarts)
        .where(eq(usageMeteringStarts.metric, metric));
      if (row === undefined) throw new Error('The metering start was not recorded.');
      return row.startedAt;
    });
  }
  // #endregion
}

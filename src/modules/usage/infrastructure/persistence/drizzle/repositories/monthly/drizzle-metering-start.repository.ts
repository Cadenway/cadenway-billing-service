import type { DatabaseSchema, SystemTransactionRunner } from '@cadenway/nest-common/database';
import { eq, sql } from 'drizzle-orm';

import type { MeteringStartRegistry } from '../../../../../application/ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import { usageMeteringStarts } from '../../schemas/monthly/monthly-usage.schema.js';

/** Keeps each metric's coverage start, shared by every replica of the deployment. */
export class DrizzleMeteringStartRepository implements MeteringStartRegistry {
  // #region Constructor
  /** Receives the system runner: the start holds no organization data. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /**
   * Upserts in one statement: a new row or a different durable identity takes the database time,
   * the same identity keeps the stored start. Replicas registering the same durable agree.
   */
  public recordStart(metric: MonthlyMetric, consumerCreatedAt: string): Promise<Date> {
    return this.system.run(async (scope) => {
      await scope.db
        .insert(usageMeteringStarts)
        .values({ metric, consumerCreatedAt })
        .onConflictDoUpdate({
          target: usageMeteringStarts.metric,
          set: { startedAt: sql`now()`, consumerCreatedAt },
          setWhere: sql`${usageMeteringStarts.consumerCreatedAt} is distinct from excluded.consumer_created_at`,
        });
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

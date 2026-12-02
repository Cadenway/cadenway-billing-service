import type { DatabaseSchema, SystemTransactionRunner } from '@cadenway/nest-common/database';
import { and, eq, sql } from 'drizzle-orm';

import type { MeteringStartRegistry } from '../../../../../application/ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import { usageMeteringStarts } from '../../schemas/monthly/monthly-usage.schema.js';

/** Keeps each metric's current metering generation, moving it only forward, for every replica. */
export class DrizzleMeteringStartRepository implements MeteringStartRegistry {
  // #region Constructor
  /** Receives the system runner: the generation holds no organization data. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /**
   * Inserts the first generation, or moves the start to the durable's creation time when it is
   * strictly later. The conditional update takes the row lock, so it waits for increments holding
   * the shared lock and re-checks the condition on the latest row. The start is truncated to the
   * millisecond so it round-trips exactly through the counters' `generation_start`.
   */
  public async syncStart(metric: MonthlyMetric, consumerCreatedAt: string): Promise<Date> {
    const current = await this.system.run(
      async (scope) => {
        const [row] = await scope.db
          .select()
          .from(usageMeteringStarts)
          .where(eq(usageMeteringStarts.metric, metric));
        return row;
      },
      { readOnly: true },
    );
    if (current?.consumerCreatedAt === consumerCreatedAt) return current.startedAt;

    return this.system.run(async (scope) => {
      const createdAt = sql`date_trunc('milliseconds', ${consumerCreatedAt}::timestamptz)`;
      const [inserted] = await scope.db
        .insert(usageMeteringStarts)
        .values({ metric, startedAt: createdAt, consumerCreatedAt })
        .onConflictDoNothing()
        .returning({ startedAt: usageMeteringStarts.startedAt });
      if (inserted !== undefined) return inserted.startedAt;
      const [advanced] = await scope.db
        .update(usageMeteringStarts)
        .set({ startedAt: createdAt, consumerCreatedAt })
        .where(
          and(
            eq(usageMeteringStarts.metric, metric),
            sql`${createdAt} > ${usageMeteringStarts.startedAt}`,
          ),
        )
        .returning({ startedAt: usageMeteringStarts.startedAt });
      if (advanced !== undefined) return advanced.startedAt;
      const [kept] = await scope.db
        .select({ startedAt: usageMeteringStarts.startedAt })
        .from(usageMeteringStarts)
        .where(eq(usageMeteringStarts.metric, metric));
      if (kept === undefined) throw new Error('The metering generation was not recorded.');
      return kept.startedAt;
    });
  }
  // #endregion
}

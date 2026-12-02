import type { DatabaseSchema, SystemTransactionRunner } from '@cadenway/nest-common/database';
import { and, eq, gte, sql } from 'drizzle-orm';

import type { MeteringStartRegistry } from '../../../../../application/ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import {
  usageMeteringStarts,
  usagePeriodCounters,
} from '../../schemas/monthly/monthly-usage.schema.js';

/** Keeps each metric's measurement start in step with its durable, for every replica. */
export class DrizzleMeteringStartRepository implements MeteringStartRegistry {
  // #region Constructor
  /** Receives the system runner: the restart spans every organization's counters. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /**
   * Reads the stored identity without a lock first. On a new or different identity it locks the
   * start row, sets the start to the durable's creation time as PostgreSQL parses it, and deletes
   * the metric's counters from that month on, in one system transaction. Increments hold a shared
   * lock on the same row, so each one is either deleted with the old measurement or checked
   * against the new start.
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
      const createdAt = sql`${consumerCreatedAt}::timestamptz`;
      // A first registration has no counters to drop: increments wait for a recorded start.
      const [inserted] = await scope.db
        .insert(usageMeteringStarts)
        .values({ metric, startedAt: createdAt, consumerCreatedAt })
        .onConflictDoNothing()
        .returning({ startedAt: usageMeteringStarts.startedAt });
      if (inserted !== undefined) return inserted.startedAt;
      const [locked] = await scope.db
        .select()
        .from(usageMeteringStarts)
        .where(eq(usageMeteringStarts.metric, metric))
        .for('update');
      if (locked === undefined) throw new Error('The metering start could not be locked.');
      // Another replica may have restarted the measurement for the same durable meanwhile.
      if (locked.consumerCreatedAt === consumerCreatedAt) return locked.startedAt;
      const [restarted] = await scope.db
        .update(usageMeteringStarts)
        .set({ startedAt: createdAt, consumerCreatedAt })
        .where(eq(usageMeteringStarts.metric, metric))
        .returning({ startedAt: usageMeteringStarts.startedAt });
      if (restarted === undefined) throw new Error('The metering start was not recorded.');
      await scope.db
        .delete(usagePeriodCounters)
        .where(
          and(
            eq(usagePeriodCounters.metric, metric),
            gte(
              usagePeriodCounters.periodStart,
              sql`date_trunc('month', ${restarted.startedAt}::timestamptz, 'UTC')`,
            ),
          ),
        );
      return restarted.startedAt;
    });
  }
  // #endregion
}

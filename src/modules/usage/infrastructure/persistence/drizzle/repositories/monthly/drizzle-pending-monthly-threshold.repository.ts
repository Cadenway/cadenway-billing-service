import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type SystemTransactionRunner,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { PendingMonthlyThreshold } from '../../../../../application/models/monthly/pending-monthly-threshold.model.js';
import type { PendingMonthlyThresholdReader } from '../../../../../application/ports/outbound/persistence/monthly/pending-monthly-threshold-reader.port.js';

const pendingRows = z.array(
  z.object({
    organization_id: z.uuid(),
    metric: z.enum(['api-calls', 'automation-runs']),
    event_version: z.coerce.number().int().min(1).max(Number.MAX_SAFE_INTEGER),
  }),
);

/** Lists due pending monthly crossings of every organization in a read-only system transaction. */
export class DrizzlePendingMonthlyThresholdRepository implements PendingMonthlyThresholdReader {
  // #region Constructor
  /** Receives the system runner. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /**
   * Walks the partial index of pending rows by `next_attempt_at`, so a postponed crossing never
   * holds back the others; the lower-version check uses the unique version index.
   */
  public list(limit: number): Promise<readonly PendingMonthlyThreshold[]> {
    assertNoActiveTransaction();
    return this.system.run(
      async (scope) => {
        const result = await scope.client.query(
          `select crossing.organization_id, crossing.metric, crossing.event_version
             from usage_monthly_thresholds as crossing
            where crossing.confirmed_at is null
              and crossing.next_attempt_at <= now()
              and not exists (
                select 1 from usage_monthly_thresholds as earlier
                 where earlier.organization_id = crossing.organization_id
                   and earlier.metric = crossing.metric
                   and earlier.event_version < crossing.event_version
                   and earlier.confirmed_at is null
              )
            order by crossing.next_attempt_at, crossing.event_version
            limit $1`,
          [limit],
        );
        return pendingRows.parse(result.rows).map((row): PendingMonthlyThreshold => ({
          organizationId: row.organization_id,
          metric: row.metric,
          eventVersion: row.event_version,
        }));
      },
      { readOnly: true },
    );
  }
  // #endregion
}

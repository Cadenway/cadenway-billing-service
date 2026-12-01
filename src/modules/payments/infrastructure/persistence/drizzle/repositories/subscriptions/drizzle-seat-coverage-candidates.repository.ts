import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type SystemTransactionRunner,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { SeatCoverageCandidates } from '../../../../../application/ports/outbound/persistence/subscriptions/seat-coverage-candidates.port.js';

const rows = z.array(z.object({ organization_id: z.uuid() }));

/** Lists coverage candidates from `subscription_records` in read-only system transactions. */
export class DrizzleSeatCoverageCandidates implements SeatCoverageCandidates {
  // #region Constructor
  /** Receives the system runner. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /**
   * Adjustable Team records with a pending renewal floor and no reservation, in organization
   * order after the cursor. A past-due, unpaid or paused period keeps its floor without taking a
   * place in the queue.
   */
  public renewals(after: string | null, limit: number): Promise<readonly string[]> {
    return this.list(
      `select organization_id from subscription_records
       where renewal_seat_floor is not null and reservation_id is null
         and plan = 'team' and status in ('active', 'trialing')
         and ($1::uuid is null or organization_id > $1::uuid)
       order by organization_id limit $2`,
      [after, limit],
    );
  }

  /** Active or trialing Team records after the cursor, in organization order. */
  public page(after: string | null, limit: number): Promise<readonly string[]> {
    return this.list(
      `select organization_id from subscription_records
       where plan = 'team' and status in ('active', 'trialing')
         and ($1::uuid is null or organization_id > $1::uuid)
       order by organization_id limit $2`,
      [after, limit],
    );
  }

  private list(sql: string, parameters: readonly unknown[]): Promise<readonly string[]> {
    assertNoActiveTransaction();
    return this.system.run(
      async (scope) => {
        const result = await scope.client.query(sql, [...parameters]);
        return rows.parse(result.rows).map((row) => row.organization_id);
      },
      { readOnly: true },
    );
  }
  // #endregion
}

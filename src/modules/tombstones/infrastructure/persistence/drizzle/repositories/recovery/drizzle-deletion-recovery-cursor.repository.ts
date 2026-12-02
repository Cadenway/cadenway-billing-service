import type { DatabaseSchema, SystemTransactionRunner } from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { DeletionRecoveryCursor } from '../../../../../application/ports/outbound/persistence/recovery/deletion-recovery-cursor.port.js';

const source = 'organization-service';

/** The single recovery row of `organization_deletion_recovery`, in system transactions. */
export class DrizzleDeletionRecoveryCursor implements DeletionRecoveryCursor {
  // #region Constructor
  /** Receives the system runner; the row holds no organization data. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Reads the stored cursor, `null` before the first page. */
  public read(): Promise<string | null> {
    return this.system.run(
      async (scope) => {
        const result = await scope.client.query(
          'select cursor from organization_deletion_recovery where source = $1',
          [source],
        );
        return (
          z.object({ cursor: z.string().nullable() }).optional().parse(result.rows[0])?.cursor ??
          null
        );
      },
      { readOnly: true },
    );
  }

  /** Upserts the cursor and, at the end of the export, when the pass completed. */
  public save(cursor: string | null, complete: boolean): Promise<void> {
    return this.system.run(async (scope) => {
      await scope.client.query(
        `insert into organization_deletion_recovery (source, cursor, completed_at, updated_at)
         values ($1, $2, case when $3 then clock_timestamp() end, clock_timestamp())
         on conflict (source) do update
         set cursor = excluded.cursor,
             completed_at = coalesce(excluded.completed_at, organization_deletion_recovery.completed_at),
             updated_at = clock_timestamp()`,
        [source, cursor, complete],
      );
    });
  }
  // #endregion
}

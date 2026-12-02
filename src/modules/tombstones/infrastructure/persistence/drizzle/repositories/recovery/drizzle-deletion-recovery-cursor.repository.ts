import type { DatabaseSchema, SystemTransactionRunner } from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { DeletionRecoveryCursor } from '../../../../../application/ports/outbound/persistence/recovery/deletion-recovery-cursor.port.js';

const source = 'organization-service';

const recoveryRow = z
  .object({ cursor: z.string().nullable(), scan_started_at: z.date().nullable() })
  .optional();

/** The single recovery row of `organization_deletion_recovery`, in system transactions. */
export class DrizzleDeletionRecoveryCursor implements DeletionRecoveryCursor {
  // #region Constructor
  /** Receives the system runner; the row holds no organization data. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Reads the stored cursor and scan start, both `null` before the first scan. */
  public read(): ReturnType<DeletionRecoveryCursor['read']> {
    return this.system.run(
      async (scope) => {
        const result = await scope.client.query(
          'select cursor, scan_started_at from organization_deletion_recovery where source = $1',
          [source],
        );
        const row = recoveryRow.parse(result.rows[0]);
        return { cursor: row?.cursor ?? null, scanStartedAt: row?.scan_started_at ?? null };
      },
      { readOnly: true },
    );
  }

  /** Upserts the cursor, the scan start and, at the end of the export, when it completed. */
  public save(
    cursor: string | null,
    progress: Parameters<DeletionRecoveryCursor['save']>[1],
  ): Promise<void> {
    return this.system.run(async (scope) => {
      await scope.client.query(
        `insert into organization_deletion_recovery
           (source, cursor, scan_started_at, completed_at, updated_at)
         values ($1, $2, $3, case when $4 then clock_timestamp() end, clock_timestamp())
         on conflict (source) do update
         set cursor = excluded.cursor,
             scan_started_at = excluded.scan_started_at,
             completed_at = coalesce(excluded.completed_at, organization_deletion_recovery.completed_at),
             updated_at = clock_timestamp()`,
        [source, cursor, progress.scanStartedAt, progress.complete],
      );
    });
  }
  // #endregion
}

import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type SystemTransactionRunner,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { UsageOrganizationRoster } from '../../../../../application/ports/outbound/persistence/organizations/usage-organization-roster.port.js';

/** Reads `usage_organizations` by primary key order in a read-only system transaction. */
export class DrizzleUsageOrganizationRoster implements UsageOrganizationRoster {
  // #region Constructor
  /** Receives the system runner. */
  public constructor(private readonly system: SystemTransactionRunner<DatabaseSchema>) {}
  // #endregion

  // #region Methods
  /** Uses the primary key index; the cursor keeps each read bounded. */
  public page(after: string | null, limit: number): Promise<readonly string[]> {
    assertNoActiveTransaction();
    return this.system.run(
      async (scope) => {
        const result = await scope.client.query(
          `select organization_id from usage_organizations
           where $1::uuid is null or organization_id > $1::uuid
           order by organization_id limit $2`,
          [after, limit],
        );
        return z
          .array(z.object({ organization_id: z.uuid() }))
          .parse(result.rows)
          .map((row) => row.organization_id);
      },
      { readOnly: true },
    );
  }
  // #endregion
}

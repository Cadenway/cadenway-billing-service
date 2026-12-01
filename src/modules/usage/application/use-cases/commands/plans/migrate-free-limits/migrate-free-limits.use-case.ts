import type { FreeEntitlementMigrator } from '../../../../ports/outbound/billing/plans/free-entitlement-migrator.port.js';
import type { UsageOrganizationRoster } from '../../../../ports/outbound/persistence/organizations/usage-organization-roster.port.js';

const batchSize = 50;

/**
 * Walks the enrolled organizations in bounded batches and asks Payments to commit the current
 * Free allowance for each one still on the former limits. A cursor wraps around the roster, so a
 * failing organization never holds back the others and is tried again on the next round; the
 * migration itself changes nothing for an organization already migrated.
 */
export class MigrateFreeLimits {
  // #region Properties
  /** Last organization of the previous batch, `null` to start from the beginning. */
  private cursor: string | null = null;
  // #endregion

  // #region Constructor
  /** Binds the roster and the Payments migration. */
  public constructor(
    private readonly roster: UsageOrganizationRoster,
    private readonly migrator: FreeEntitlementMigrator,
  ) {}
  // #endregion

  // #region Methods
  /** Returns how many organizations this pass migrated. */
  public async execute(): Promise<number> {
    const organizations = await this.roster.page(this.cursor, batchSize);
    this.cursor = organizations.length < batchSize ? null : (organizations.at(-1) ?? null);
    let migrated = 0;
    for (const organizationId of organizations) {
      const result = await this.migrator.migrate(organizationId).catch(() => 'unchanged');
      if (result === 'migrated') migrated += 1;
    }
    return migrated;
  }
  // #endregion
}

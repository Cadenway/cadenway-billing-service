import type { FreeEntitlementMigrator } from '../../../../ports/outbound/billing/plans/free-entitlement-migrator.port.js';
import type { UsageOrganizationRoster } from '../../../../ports/outbound/persistence/organizations/usage-organization-roster.port.js';
import type { MigrateFreeLimitsOutput } from './migrate-free-limits.output.js';

const batchSize = 50;

/**
 * Walks the enrolled organizations in bounded batches and asks Payments to commit the current
 * Free allowance for each one still on the former limits. Each organization is isolated: a
 * failure is reported as `failed` with its error and never stops the batch. A cursor wraps
 * around the roster, so a failing organization never holds back the others and is tried again
 * on the next round; the migration itself changes nothing for an organization already migrated.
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
  /** Returns the migrated, unchanged and failed organizations of this pass. */
  public async execute(): Promise<MigrateFreeLimitsOutput> {
    const organizations = await this.roster.page(this.cursor, batchSize);
    this.cursor = organizations.length < batchSize ? null : (organizations.at(-1) ?? null);
    let migrated = 0;
    let unchanged = 0;
    const failed: { readonly organizationId: string; readonly error: unknown }[] = [];
    for (const organizationId of organizations) {
      try {
        if ((await this.migrator.migrate(organizationId)) === 'migrated') migrated += 1;
        else unchanged += 1;
      } catch (error: unknown) {
        failed.push({ organizationId, error });
      }
    }
    return { migrated, unchanged, failed };
  }
  // #endregion
}

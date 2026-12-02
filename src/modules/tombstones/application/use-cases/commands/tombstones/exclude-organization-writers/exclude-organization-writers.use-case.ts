import type { OrganizationTombstoneStore } from '../../../../ports/outbound/persistence/tombstones/organization-tombstone-store.port.js';
import type { ExcludeOrganizationWritersInput } from './exclude-organization-writers.input.js';

/**
 * Takes the organization's deletion lock exclusively in the caller's tenant transaction, the lock
 * every guarded writer takes shared with its tombstone check. The erasure takes it before reading
 * what remains (a Checkout reservation sent to Stripe, a binding), so no writer that passed its
 * check is still in flight when it decides.
 */
export class ExcludeOrganizationWriters {
  // #region Constructor
  /** Receives the tombstone store. */
  public constructor(
    private readonly tombstones: Pick<OrganizationTombstoneStore, 'excludeWriters'>,
  ) {}
  // #endregion

  // #region Methods
  /** Holds the lock until the caller's transaction ends. */
  public execute(input: ExcludeOrganizationWritersInput): Promise<void> {
    return this.tombstones.excludeWriters(input.organizationId);
  }
  // #endregion
}

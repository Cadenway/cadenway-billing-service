import type { OrganizationTombstoneStore } from '../../../../ports/outbound/persistence/tombstones/organization-tombstone-store.port.js';
import type { CheckOrganizationDeletedInput } from './check-organization-deleted.input.js';

/**
 * Tells whether an organization is deleted for good, in the caller's tenant transaction when one
 * is open. A writer that checks it there before writing rows of the organization either commits
 * before the tombstone, so the erasure removes its rows, or sees the tombstone and writes nothing:
 * nothing can recreate rows of a deleted organization.
 */
export class CheckOrganizationDeleted {
  // #region Constructor
  /** Receives the tombstone store. */
  public constructor(private readonly tombstones: Pick<OrganizationTombstoneStore, 'isDeleted'>) {}
  // #endregion

  // #region Methods
  /** Returns `true` once the organization has a tombstone. */
  public execute(input: CheckOrganizationDeletedInput): Promise<boolean> {
    return this.tombstones.isDeleted(input.organizationId);
  }
  // #endregion
}

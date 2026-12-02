import type { OrganizationTombstoneStore } from '../../../../ports/outbound/persistence/tombstones/organization-tombstone-store.port.js';
import type { RecordOrganizationDeletionInput } from './record-organization-deletion.input.js';

/**
 * Records the tombstone of an organization deleted for good. `organization.deleted.v1` is final
 * whatever Billing applied before (`asyncapi/organization-service.yaml`, "Ordering of the deletion
 * events"): no sequence is compared, and once the tombstone exists every later event or Stripe
 * delivery of the organization is dropped. Idempotent per organization, whether the deletion comes
 * from the event, a redelivery or the export; the erasure itself runs later, in batches.
 */
export class RecordOrganizationDeletion {
  // #region Constructor
  /** Receives the tombstone store bound to the current tenant transaction. */
  public constructor(private readonly tombstones: Pick<OrganizationTombstoneStore, 'record'>) {}
  // #endregion

  // #region Methods
  /** Returns `known` when the organization already had a tombstone. */
  public execute(input: RecordOrganizationDeletionInput): Promise<'recorded' | 'known'> {
    if (Number.isNaN(input.deletedAt.getTime())) {
      return Promise.reject(new Error('The deletion time is invalid.'));
    }
    return this.tombstones.record({
      organizationId: input.organizationId,
      deletedAt: input.deletedAt,
      eventId: input.eventId,
    });
  }
  // #endregion
}

import type { DeletedOrganizationReader } from '../../../../ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { OrganizationSalesErasure } from '../../../../ports/outbound/transactions/erasure/organization-sales-erasure.port.js';
import type { EraseOrganizationSalesRequestsInput } from './erase-organization-sales-requests.input.js';

/** Rows deleted per table and transaction. */
const batchSize = 500;

/**
 * Erases one batch of the sales requests of a deleted organization and their idempotency records,
 * whole rows this time, not only their personal data. Idempotent and resumable. The published
 * `sales-request.submitted.v1` stays with notification-service, which erases on its own tombstone.
 */
export class EraseOrganizationSalesRequests {
  // #region Constructor
  /** Receives the erasure transactions and the tombstones. */
  public constructor(
    private readonly store: OrganizationSalesErasure,
    private readonly tombstones: DeletedOrganizationReader,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Returns `more` while rows remain and `done` once none remains.
   *
   * @throws {Error} When the organization has no tombstone.
   */
  public async execute(input: EraseOrganizationSalesRequestsInput): Promise<'more' | 'done'> {
    if (!(await this.tombstones.isDeleted(input.organizationId))) {
      throw new Error('Only the rows of a deleted organization are erased.');
    }
    return this.store.eraseBatch(input.organizationId, batchSize);
  }
  // #endregion
}

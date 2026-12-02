import type { DeletedOrganizationReader } from '../../../../ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { OrganizationUsageErasure } from '../../../../ports/outbound/transactions/erasure/organization-usage-erasure.port.js';
import type { EraseOrganizationUsageInput } from './erase-organization-usage.input.js';

/** Rows deleted per table and transaction. */
const batchSize = 500;

/**
 * Erases one batch of the Usage rows of a deleted organization: its projection (generations,
 * observations, threshold intents), its monthly counters and crossings, then its enrollment.
 * Idempotent and resumable: each batch commits on its own and a later call continues with what
 * remains. The tombstone keeps every later source event from recreating them.
 */
export class EraseOrganizationUsage {
  // #region Constructor
  /** Receives the erasure transactions and the tombstones. */
  public constructor(
    private readonly store: OrganizationUsageErasure,
    private readonly tombstones: DeletedOrganizationReader,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Returns `more` while rows remain and `done` once none remains.
   *
   * @throws {Error} When the organization has no tombstone.
   */
  public async execute(input: EraseOrganizationUsageInput): Promise<'more' | 'done'> {
    if (!(await this.tombstones.isDeleted(input.organizationId))) {
      throw new Error('Only the rows of a deleted organization are erased.');
    }
    return this.store.eraseBatch(input.organizationId, batchSize);
  }
  // #endregion
}

import type { DeletedOrganizationSource } from '../../../../ports/outbound/organization/deletions/deleted-organization-source.port.js';
import type { DeletionRecoveryCursor } from '../../../../ports/outbound/persistence/recovery/deletion-recovery-cursor.port.js';
import type { RecordOrganizationDeletion } from '../../tombstones/record-organization-deletion/record-organization-deletion.use-case.js';

/** Page size of the export, its maximum (`listDeletedOrganizationsInternal`). */
const pageLimit = 100;

/** Pages read in one pass, so one pass stays bounded; the next pass resumes from the cursor. */
const pagesPerPass = 20;

/**
 * Recovers the deletions Billing missed (`listDeletedOrganizationsInternal`): it pages
 * organization-service's tombstones from the stored cursor and records each one, as from
 * `organization.deleted.v1`. The cursor is stored after each page is recorded, so a crash reads
 * that page again, which records nothing twice. The end of the export keeps the cursor of the last
 * page: only `nextCursor: null` ends the export, and its page is read again by the next pass. The
 * consumer of `organization.deleted.v1` is registered before the first pass, so a deletion that
 * commits during the scan reaches Billing as an event.
 */
export class RecoverDeletedOrganizations {
  // #region Constructor
  /** Receives the export, the stored cursor and the recording in each organization's context. */
  public constructor(
    private readonly source: DeletedOrganizationSource,
    private readonly cursor: DeletionRecoveryCursor,
    private readonly record: Pick<RecordOrganizationDeletion, 'execute'>,
  ) {}
  // #endregion

  // #region Methods
  /** Returns the number of deletions recorded for the first time by this pass. */
  public async execute(): Promise<number> {
    let cursor = await this.cursor.read();
    let recorded = 0;
    for (let page = 0; page < pagesPerPass; page += 1) {
      const result = await this.source.readPage(cursor, pageLimit);
      for (const item of result.items) {
        const outcome = await this.record.execute({
          organizationId: item.organizationId,
          deletedAt: item.deletedAt,
          eventId: null,
        });
        if (outcome === 'recorded') recorded += 1;
      }
      if (result.nextCursor === null) {
        await this.cursor.save(cursor, true);
        return recorded;
      }
      cursor = result.nextCursor;
      await this.cursor.save(cursor, false);
    }
    return recorded;
  }
  // #endregion
}

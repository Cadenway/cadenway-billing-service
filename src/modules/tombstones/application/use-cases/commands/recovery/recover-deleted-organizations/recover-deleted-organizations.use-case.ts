import type { DeletedOrganizationSource } from '../../../../ports/outbound/organization/deletions/deleted-organization-source.port.js';
import type { DeletionRecoveryCursor } from '../../../../ports/outbound/persistence/recovery/deletion-recovery-cursor.port.js';
import type { RecordOrganizationDeletion } from '../../tombstones/record-organization-deletion/record-organization-deletion.use-case.js';

/** Page size of the export, its maximum (`listDeletedOrganizationsInternal`). */
const pageLimit = 100;

/** Pages read in one pass, so one pass stays bounded; the next pass resumes from the cursor. */
const pagesPerPass = 20;

/** A full scan from the first page starts again once a day. */
const rescanIntervalMs = 24 * 60 * 60 * 1_000;

/**
 * Recovers the deletions Billing missed (`listDeletedOrganizationsInternal`): it pages
 * organization-service's tombstones from the stored cursor and records each one, as from
 * `organization.deleted.v1`. The cursor is stored after each page is recorded, so a crash reads
 * that page again, which records nothing twice. The end of the export keeps the cursor of its last
 * page: only `nextCursor: null` ends the export, and its page is read again by the next pass. A
 * cursor organization-service refuses restarts the scan from the first page, and a full scan from
 * the first page starts again every day, so a tombstone missed for any reason is found again. The
 * consumer of `organization.deleted.v1` is registered before the first pass, so a deletion that
 * commits during the scan reaches Billing as an event. The erasure of recorded deletions runs on
 * its own schedule, whatever the export answers.
 */
export class RecoverDeletedOrganizations {
  // #region Constructor
  /** Receives the export, the stored cursor, the recording in each organization's context and the clock. */
  public constructor(
    private readonly source: DeletedOrganizationSource,
    private readonly cursor: DeletionRecoveryCursor,
    private readonly record: Pick<RecordOrganizationDeletion, 'execute'>,
    private readonly now: () => Date = () => new Date(),
  ) {}
  // #endregion

  // #region Methods
  /**
   * Returns the number of deletions recorded for the first time by this pass.
   *
   * @throws {Error} When organization-service refuses the first page itself.
   */
  public async execute(): Promise<number> {
    const stored = await this.cursor.read();
    let { cursor, scanStartedAt } = stored;
    const now = this.now();
    if (scanStartedAt === null || now.getTime() - scanStartedAt.getTime() >= rescanIntervalMs) {
      cursor = null;
      scanStartedAt = now;
      await this.cursor.save(cursor, { complete: false, scanStartedAt });
    }
    let recorded = 0;
    for (let page = 0; page < pagesPerPass; page += 1) {
      const result = await this.source.readPage(cursor, pageLimit);
      if (result === 'cursor-rejected') {
        if (cursor === null) throw new Error('The deletion export refused its first page.');
        cursor = null;
        scanStartedAt = now;
        await this.cursor.save(cursor, { complete: false, scanStartedAt });
        continue;
      }
      for (const item of result.items) {
        const outcome = await this.record.execute({
          organizationId: item.organizationId,
          deletedAt: item.deletedAt,
          eventId: null,
        });
        if (outcome === 'recorded') recorded += 1;
      }
      if (result.nextCursor === null) {
        await this.cursor.save(cursor, { complete: true, scanStartedAt });
        return recorded;
      }
      cursor = result.nextCursor;
      await this.cursor.save(cursor, { complete: false, scanStartedAt });
    }
    return recorded;
  }
  // #endregion
}

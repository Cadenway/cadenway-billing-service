import type { ErasureLedger } from '../../../../ports/outbound/billing/tombstones/erasure-ledger.port.js';
import type { EraseDeletedOrganization } from '../erase-deleted-organization/erase-deleted-organization.use-case.js';
import type { EraseDeletedOrganizationsOutput } from './erase-deleted-organizations.output.js';

/** Due organizations handled by one pass. */
const organizationsPerPass = 10;

/**
 * One pass of the erasure worker: erases each due deleted organization in turn. A deferred or
 * failed erasure is postponed with a backoff and never abandoned, so one organization waiting for
 * Stripe never holds back the others.
 */
export class EraseDeletedOrganizations {
  // #region Constructor
  /** Receives the ledger and the erasure of one organization. */
  public constructor(
    private readonly ledger: Pick<ErasureLedger, 'listPending' | 'postpone'>,
    private readonly erase: Pick<EraseDeletedOrganization, 'execute'>,
  ) {}
  // #endregion

  // #region Methods
  /** Returns how many erasures completed and how many were postponed. */
  public async execute(): Promise<EraseDeletedOrganizationsOutput> {
    const due = await this.ledger.listPending(organizationsPerPass);
    let erased = 0;
    let postponed = 0;
    for (const candidate of due) {
      const result = await this.erase
        .execute({ organizationId: candidate.organizationId, erasureKey: candidate.erasureKey })
        .catch(() => 'failed' as const);
      if (result === 'erased') {
        erased += 1;
        continue;
      }
      postponed += 1;
      await this.ledger.postpone(candidate.organizationId, candidate.attempts);
    }
    return { erased, postponed };
  }
  // #endregion
}

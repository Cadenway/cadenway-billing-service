import type { PendingErasure } from '../../../../models/erasure/pending-erasure.model.js';
import type { OrganizationErasureLedger } from '../../../../ports/outbound/persistence/erasure/organization-erasure-ledger.port.js';
import type { ListPendingErasuresInput } from './list-pending-erasures.input.js';

/** Lists the deleted organizations whose erasure is due, across tenants, oldest due first. */
export class ListPendingErasures {
  // #region Constructor
  /** Receives the erasure ledger. */
  public constructor(private readonly ledger: Pick<OrganizationErasureLedger, 'listPending'>) {}
  // #endregion

  // #region Methods
  /** Returns at most `limit` due erasures. */
  public execute(input: ListPendingErasuresInput): Promise<readonly PendingErasure[]> {
    const limit = Math.max(1, Math.min(Math.trunc(input.limit), 100));
    return this.ledger.listPending(limit);
  }
  // #endregion
}

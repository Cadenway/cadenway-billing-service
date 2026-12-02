import type { OrganizationErasureLedger } from '../../../../ports/outbound/persistence/erasure/organization-erasure-ledger.port.js';
import type { CompleteOrganizationErasureInput } from './complete-organization-erasure.input.js';

/** Marks the erasure of a deleted organization complete; its tombstone stays for good. */
export class CompleteOrganizationErasure {
  // #region Constructor
  /** Receives the erasure ledger. */
  public constructor(private readonly ledger: Pick<OrganizationErasureLedger, 'complete'>) {}
  // #endregion

  // #region Methods
  /** Records the completion in the organization's tenant transaction. */
  public execute(input: CompleteOrganizationErasureInput): Promise<void> {
    return this.ledger.complete(input.organizationId);
  }
  // #endregion
}

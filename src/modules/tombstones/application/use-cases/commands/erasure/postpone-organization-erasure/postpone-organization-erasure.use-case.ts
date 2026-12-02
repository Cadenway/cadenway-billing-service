import { erasureRetryDelayMs } from '../../../../../domain/policies/erasure/erasure-retry.policy.js';
import type { OrganizationErasureLedger } from '../../../../ports/outbound/persistence/erasure/organization-erasure-ledger.port.js';
import type { PostponeOrganizationErasureInput } from './postpone-organization-erasure.input.js';

/** Counts a deferred or failed erasure attempt and schedules the next one with a backoff. */
export class PostponeOrganizationErasure {
  // #region Constructor
  /** Receives the erasure ledger. */
  public constructor(private readonly ledger: Pick<OrganizationErasureLedger, 'postpone'>) {}
  // #endregion

  // #region Methods
  /** Records the attempt in the organization's tenant transaction. */
  public execute(input: PostponeOrganizationErasureInput): Promise<void> {
    const attempts = Math.max(0, Math.trunc(input.attempts)) + 1;
    return this.ledger.postpone(input.organizationId, attempts, erasureRetryDelayMs(attempts));
  }
  // #endregion
}

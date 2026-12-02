import type { DeletedOrganizationReader } from '../../../../ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { OrganizationPaymentsErasure } from '../../../../ports/outbound/transactions/erasure/organization-payments-erasure.port.js';
import type { EraseOrganizationPaymentsInput } from './erase-organization-payments.input.js';

/** Rows deleted per table and transaction. */
const batchSize = 500;

/**
 * Erases one batch of the Payments rows of a deleted organization: its Checkout reservations and
 * receipts, webhook inbox, reconciliation receipts, Stripe binding, idempotency records,
 * subscription record and entitlement snapshot. Idempotent and resumable: each batch commits on
 * its own and a later call continues with what remains. Invoices stay at Stripe.
 */
export class EraseOrganizationPayments {
  // #region Constructor
  /** Receives the erasure transactions and the tombstones. */
  public constructor(
    private readonly store: Pick<OrganizationPaymentsErasure, 'eraseBatch'>,
    private readonly tombstones: Pick<DeletedOrganizationReader, 'isDeleted'>,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Returns `more` while rows remain, `done` once none remains and `deferred` while a subscription
   * mutation reservation is unresolved.
   *
   * @throws {Error} When the organization has no tombstone.
   */
  public async execute(
    input: EraseOrganizationPaymentsInput,
  ): Promise<'more' | 'done' | 'deferred'> {
    if (!(await this.tombstones.isDeleted(input.organizationId))) {
      throw new Error('Only the rows of a deleted organization are erased.');
    }
    const result = await this.store.eraseBatch(input.organizationId, batchSize);
    return result === 'reserved' ? 'deferred' : result;
  }
  // #endregion
}

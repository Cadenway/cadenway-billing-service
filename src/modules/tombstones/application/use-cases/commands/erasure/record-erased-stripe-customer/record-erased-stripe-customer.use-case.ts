import type { OrganizationErasureLedger } from '../../../../ports/outbound/persistence/erasure/organization-erasure-ledger.port.js';
import type { RecordErasedStripeCustomerInput } from './record-erased-stripe-customer.input.js';

/**
 * Keeps the Stripe customer of a deleted organization on its tombstone before its binding is
 * erased, so that a Stripe delivery for that customer after the erasure is acknowledged and
 * ignored. Idempotent: recording the same customer again changes nothing.
 */
export class RecordErasedStripeCustomer {
  // #region Constructor
  /** Receives the erasure ledger. */
  public constructor(
    private readonly ledger: Pick<OrganizationErasureLedger, 'recordStripeCustomer'>,
  ) {}
  // #endregion

  // #region Methods
  /** Records the customer in the organization's tenant transaction. */
  public execute(input: RecordErasedStripeCustomerInput): Promise<void> {
    if (!/^cus_[A-Za-z0-9_]{1,250}$/u.test(input.customerId)) {
      return Promise.reject(new Error('The Stripe customer identifier is invalid.'));
    }
    return this.ledger.recordStripeCustomer(input.organizationId, input.customerId);
  }
  // #endregion
}

import type { OrganizationErasureLedger } from '../../../../ports/outbound/persistence/erasure/organization-erasure-ledger.port.js';
import type { RecordErasedStripeReferencesInput } from './record-erased-stripe-references.input.js';

const customerPattern = /^cus_[A-Za-z0-9_]{1,250}$/u;
const providerKeyPattern = /^checkout_[A-Za-z0-9_-]{1,246}$/u;
const sessionPattern = /^cs_[A-Za-z0-9_]{1,252}$/u;

/**
 * Keeps the Stripe customer and the Checkouts of a deleted organization on its tombstone before
 * its rows are erased, so that a Stripe delivery for them after the erasure, a session that
 * expires or completes late included, is acknowledged and ignored instead of retried.
 * Idempotent: recording the same references again changes nothing.
 */
export class RecordErasedStripeReferences {
  // #region Constructor
  /** Receives the erasure ledger. */
  public constructor(
    private readonly ledger: Pick<OrganizationErasureLedger, 'recordStripeReferences'>,
  ) {}
  // #endregion

  // #region Methods
  /** Records the references in the organization's tenant transaction. */
  public execute(input: RecordErasedStripeReferencesInput): Promise<void> {
    const valid =
      (input.customerId === null || customerPattern.test(input.customerId)) &&
      input.checkouts.every(
        (checkout) =>
          providerKeyPattern.test(checkout.providerKey) &&
          (checkout.sessionId === null || sessionPattern.test(checkout.sessionId)),
      );
    if (!valid) return Promise.reject(new Error('A Stripe reference is invalid.'));
    return this.ledger.recordStripeReferences(input.organizationId, {
      customerId: input.customerId,
      checkouts: input.checkouts,
    });
  }
  // #endregion
}

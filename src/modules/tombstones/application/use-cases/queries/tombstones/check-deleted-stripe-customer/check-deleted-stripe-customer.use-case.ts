import type { OrganizationTombstoneStore } from '../../../../ports/outbound/persistence/tombstones/organization-tombstone-store.port.js';
import type { CheckDeletedStripeCustomerInput } from './check-deleted-stripe-customer.input.js';

/**
 * Tells whether a Stripe customer belonged to an organization deleted for good, once its binding
 * is erased: "A Stripe event for a deleted organization is acknowledged and ignored"
 * (`openapi/internal/billing-service.yaml`). Runs outside any transaction.
 */
export class CheckDeletedStripeCustomer {
  // #region Constructor
  /** Receives the tombstone store. */
  public constructor(
    private readonly tombstones: Pick<OrganizationTombstoneStore, 'isStripeCustomerDeleted'>,
  ) {}
  // #endregion

  // #region Methods
  /** Returns `true` for the customer of a deleted organization. */
  public execute(input: CheckDeletedStripeCustomerInput): Promise<boolean> {
    return this.tombstones.isStripeCustomerDeleted(input.customerId);
  }
  // #endregion
}

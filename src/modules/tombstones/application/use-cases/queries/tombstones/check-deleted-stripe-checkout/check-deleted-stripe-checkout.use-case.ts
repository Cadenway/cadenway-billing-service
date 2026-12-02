import type { OrganizationTombstoneStore } from '../../../../ports/outbound/persistence/tombstones/organization-tombstone-store.port.js';
import type { CheckDeletedStripeCheckoutInput } from './check-deleted-stripe-checkout.input.js';

/**
 * Tells whether a Checkout belonged to an organization deleted for good, once its reservation is
 * erased, so that its delivery is acknowledged and ignored instead of retried. Runs outside any
 * transaction.
 */
export class CheckDeletedStripeCheckout {
  // #region Constructor
  /** Receives the tombstone store. */
  public constructor(
    private readonly tombstones: Pick<OrganizationTombstoneStore, 'isCheckoutDeleted'>,
  ) {}
  // #endregion

  // #region Methods
  /** Returns `true` for a Checkout of a deleted organization. */
  public execute(input: CheckDeletedStripeCheckoutInput): Promise<boolean> {
    return this.tombstones.isCheckoutDeleted({
      providerKey: input.providerKey,
      sessionId: input.sessionId,
    });
  }
  // #endregion
}

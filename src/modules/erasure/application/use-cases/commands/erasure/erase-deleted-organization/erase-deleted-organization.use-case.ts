import type { SubscriptionCancellation } from '../../../../ports/outbound/billing/payments/subscription-cancellation.port.js';
import type { OrganizationRowsEraser } from '../../../../ports/outbound/billing/rows/organization-rows-eraser.port.js';
import type { ErasureLedger } from '../../../../ports/outbound/billing/tombstones/erasure-ledger.port.js';
import type { EraseDeletedOrganizationInput } from './erase-deleted-organization.input.js';

/** Batches one attempt runs per module before yielding to the next due organization. */
const batchesPerAttempt = 200;

/**
 * Carries out the final side effects of `organization.deleted.v1` for Billing
 * (`openapi/internal/billing-service.yaml`, "Deletion of an organization"): it cancels the Stripe
 * subscription at once without refund, keeps the Stripe customer on the tombstone so later
 * deliveries are acknowledged, then erases the rows of Payments, Usage, Sales and the kit tables
 * in that order, batch by batch, and marks the erasure complete. Every step is idempotent, so an
 * attempt interrupted anywhere resumes from what remains; no event is emitted per erased row.
 */
export class EraseDeletedOrganization {
  // #region Constructor
  /** Receives the cancellation, the ledger and the erasers in erasure order. */
  public constructor(
    private readonly subscription: SubscriptionCancellation,
    private readonly ledger: Pick<ErasureLedger, 'recordStripeReferences' | 'complete'>,
    private readonly erasers: readonly OrganizationRowsEraser[],
  ) {}
  // #endregion

  // #region Methods
  /** Returns `erased` once every row is gone, `deferred` when the next attempt must continue. */
  public async execute(input: EraseDeletedOrganizationInput): Promise<'erased' | 'deferred'> {
    const { organizationId } = input;
    const cancellation = await this.subscription.cancel(organizationId, input.erasureKey);
    if (cancellation.customerId !== null || cancellation.checkouts.length > 0) {
      await this.ledger.recordStripeReferences(organizationId, {
        customerId: cancellation.customerId,
        checkouts: cancellation.checkouts,
      });
    }
    if (cancellation.status === 'deferred') return 'deferred';
    for (const eraser of this.erasers) {
      let result: 'more' | 'done' | 'deferred' = 'more';
      for (let batch = 0; batch < batchesPerAttempt && result === 'more'; batch += 1) {
        result = await eraser.erase(organizationId);
      }
      if (result !== 'done') return 'deferred';
    }
    await this.ledger.complete(organizationId);
    return 'erased';
  }
  // #endregion
}

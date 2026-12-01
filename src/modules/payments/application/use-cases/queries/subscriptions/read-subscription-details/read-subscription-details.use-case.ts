import type { SubscriptionRecordBackfill } from '../../../../services/subscriptions/subscription-record-backfill.service.js';
import type { StripeSubscriptionParts } from '../../../../models/subscriptions/stripe-subscription-parts.model.js';
import type { SubscriptionRecordReader } from '../../../../ports/outbound/persistence/subscriptions/subscription-record-reader.port.js';
import type { SubscriptionDetailsProvider } from '../../../../ports/outbound/providers/subscriptions/subscription-details-provider.port.js';
import type { ReadSubscriptionDetailsInput } from './read-subscription-details.input.js';
import type { ReadSubscriptionDetailsOutput } from './read-subscription-details.output.js';

/**
 * Reads the committed record (`getBillingSubscriptionDetailsInternal`) and the parts Stripe
 * holds: price, period and next invoice of a paid subscription, payment method and billing
 * details of a bound customer. Stripe reads happen outside any transaction; Stripe identifiers
 * are never returned. Returns `null` when the committed state is unavailable.
 */
export class ReadSubscriptionDetails {
  // #region Constructor
  /** Binds the committed state and the Stripe reads, `null` while Stripe is not configured. */
  public constructor(
    private readonly records: SubscriptionRecordReader,
    private readonly stripe: SubscriptionDetailsProvider | null,
    private readonly backfill?: Pick<SubscriptionRecordBackfill, 'ensure'>,
  ) {}
  // #endregion

  // #region Methods
  /** Combines the committed record with the parts Stripe answered in time. */
  public async execute(
    input: ReadSubscriptionDetailsInput,
  ): Promise<ReadSubscriptionDetailsOutput | null> {
    let bound = await this.records.read(input.organizationId);
    // A Team subscription settled before records existed gets its record from Stripe first.
    if (
      bound === null &&
      this.backfill !== undefined &&
      (await this.backfill.ensure(input.organizationId).catch(() => false))
    ) {
      bound = await this.records.read(input.organizationId);
    }
    if (bound === null) return null;
    const { record, entitlement } = bound.committed;
    const paid = record.status !== 'none' ? record.subscriptionId : null;
    let parts: StripeSubscriptionParts = {
      price: null,
      billingPeriod: null,
      upcomingInvoice: null,
      paymentMethod: null,
      billingContact: null,
      partial: [],
    };
    if (paid !== null || bound.customerId !== null) {
      parts =
        this.stripe === null
          ? {
              ...parts,
              partial:
                paid === null
                  ? ['paymentMethod', 'billingContact']
                  : [
                      'price',
                      'billingPeriod',
                      'upcomingInvoice',
                      'paymentMethod',
                      'billingContact',
                    ],
            }
          : await this.stripe.read({ customerId: bound.customerId, subscriptionId: paid });
    }
    return {
      ...parts,
      plan: record.plan,
      status: record.status,
      version: record.version,
      seats: { limit: entitlement.seatLimit, quantity: record.seatQuantity },
      scheduledSeatChange:
        record.scheduledSeatChange === null
          ? null
          : {
              requestedQuantity: record.scheduledSeatChange.requestedQuantity,
              quantity: record.scheduledSeatChange.quantity,
              effectiveAt: record.scheduledSeatChange.effectiveAt.toISOString(),
            },
      scheduledPlanChange:
        record.scheduledPlanChange === null
          ? null
          : {
              plan: record.scheduledPlanChange.plan,
              effectiveAt: record.scheduledPlanChange.effectiveAt.toISOString(),
            },
    };
  }
  // #endregion
}

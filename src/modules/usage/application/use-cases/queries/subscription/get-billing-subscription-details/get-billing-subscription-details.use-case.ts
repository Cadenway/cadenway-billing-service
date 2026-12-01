import type { SubscriptionDetailsReader } from '../../../../ports/outbound/billing/subscription/subscription-details-reader.port.js';
import type { ActiveUsageReader } from '../../../../ports/outbound/persistence/usage/active-usage-reader.port.js';
import type { GetBillingSubscriptionDetailsInput } from './get-billing-subscription-details.input.js';
import type { GetBillingSubscriptionDetailsOutput } from './get-billing-subscription-details.output.js';

/**
 * Reads the subscription details (`getBillingSubscriptionDetailsInternal`): the committed record
 * and Stripe parts from Payments, with the seats in use from the verified usage projection.
 * Returns `null` when either the committed state or the seat usage baseline is unavailable.
 */
export class GetBillingSubscriptionDetails {
  // #region Constructor
  /** Receives the verified usage reader and the Payments details. */
  public constructor(
    private readonly usage: ActiveUsageReader,
    private readonly details: SubscriptionDetailsReader,
  ) {}
  // #endregion

  // #region Methods
  /** Reads the usage first, then Payments, outside any transaction of its own. */
  public async execute(
    input: GetBillingSubscriptionDetailsInput,
  ): Promise<GetBillingSubscriptionDetailsOutput | null> {
    const totals = await this.usage.read(input.organizationId);
    if (totals === null) return null;
    const details = await this.details.read(input.organizationId);
    if (details === null) return null;
    return { ...details, seats: { ...details.seats, used: totals.seats } };
  }
  // #endregion
}

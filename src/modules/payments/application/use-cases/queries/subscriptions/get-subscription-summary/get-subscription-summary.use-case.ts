import type { SubscriptionRecordReader } from '../../../../ports/outbound/persistence/subscriptions/subscription-record-reader.port.js';
import type { GetSubscriptionSummaryInput } from './get-subscription-summary.input.js';
import type { GetSubscriptionSummaryOutput } from './get-subscription-summary.output.js';

/** Reads the committed plan and billed seats without Stripe; `null` when unavailable. */
export class GetSubscriptionSummary {
  // #region Constructor
  /** Receives the committed record reader. */
  public constructor(private readonly records: SubscriptionRecordReader) {}
  // #endregion

  // #region Methods
  /** Uses the committed entitlement plan and the record's billed quantity. */
  public async execute(
    input: GetSubscriptionSummaryInput,
  ): Promise<GetSubscriptionSummaryOutput | null> {
    const bound = await this.records.read(input.organizationId);
    if (bound === null) return null;
    const { record, entitlement } = bound.committed;
    return { plan: entitlement.plan, seatQuantity: record.seatQuantity };
  }
  // #endregion
}

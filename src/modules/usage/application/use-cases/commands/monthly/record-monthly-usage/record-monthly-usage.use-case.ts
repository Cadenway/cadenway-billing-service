import {
  monthlyIncrement,
  usagePeriodOf,
} from '../../../../../domain/policies/monthly/usage-period.policy.js';
import type { MonthlyUsageCounterWriter } from '../../../../ports/outbound/persistence/monthly/monthly-usage-counter-writer.port.js';
import type { RecordMonthlyUsageInput } from './record-monthly-usage.input.js';

/**
 * Adds a source event's units to the counter of its UTC month. It is not idempotent by itself:
 * the kit consumer deduplicates on the event `id` and the writer joins that receipt transaction,
 * so a redelivered event adds nothing.
 */
export class RecordMonthlyUsage {
  // #region Constructor
  /** Receives the counter writer bound to the tenant transaction. */
  public constructor(private readonly counters: MonthlyUsageCounterWriter) {}
  // #endregion

  // #region Methods
  /** Validates the units and the instant before incrementing the counter. */
  public async execute(input: RecordMonthlyUsageInput): Promise<void> {
    const units = monthlyIncrement(input.units);
    const period = usagePeriodOf(input.countedAt);
    await this.counters.add(input.organizationId, input.metric, period.start, units);
  }
  // #endregion
}

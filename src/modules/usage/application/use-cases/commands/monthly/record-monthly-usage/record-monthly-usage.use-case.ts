import { MonthlyUsageError } from '../../../../../domain/errors/monthly/monthly-usage.error.js';
import { isMeasured } from '../../../../../domain/policies/monthly/metering-coverage.policy.js';
import {
  monthlyIncrement,
  usagePeriodOf,
} from '../../../../../domain/policies/monthly/usage-period.policy.js';
import type { MonthlyUsageUnitOfWork } from '../../../../ports/outbound/transactions/monthly/monthly-usage-unit-of-work.port.js';
import type { RecordMonthlyUsageInput } from './record-monthly-usage.input.js';

/**
 * Adds a source event's units to the counter of its UTC month in the metric's current generation
 * when the event is at or after that generation's start. An earlier event, such as one a new durable replays from the
 * retained stream, is acknowledged without being counted. It is not idempotent by itself: the kit
 * consumer deduplicates on the event `id` and the unit of work joins that receipt transaction.
 *
 * @throws {MonthlyUsageError} `coverage-unknown` before the metric's start is recorded, so the kit
 * redelivers the event once the registration has recorded it.
 */
export class RecordMonthlyUsage {
  // #region Constructor
  /** Receives the unit of work bound to the tenant transaction. */
  public constructor(private readonly counters: MonthlyUsageUnitOfWork) {}
  // #endregion

  // #region Methods
  /** Validates the event, checks it against the locked start, then increments the counter. */
  public async execute(input: RecordMonthlyUsageInput): Promise<void> {
    const units = monthlyIncrement(input.units);
    const period = usagePeriodOf(input.countedAt);
    await this.counters.run(input.organizationId, async (transaction) => {
      const start = await transaction.lockStart(input.metric);
      if (start === null) throw new MonthlyUsageError('coverage-unknown');
      if (!isMeasured(input.countedAt, start)) return;
      await transaction.add(input.metric, period.start, start, units);
    });
  }
  // #endregion
}

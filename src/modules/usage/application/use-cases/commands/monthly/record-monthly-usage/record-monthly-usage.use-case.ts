import { MonthlyUsageError } from '../../../../../domain/errors/monthly/monthly-usage.error.js';
import { isMeasured } from '../../../../../domain/policies/monthly/metering-coverage.policy.js';
import { monthlyThresholdCrossedAt } from '../../../../../domain/policies/monthly/monthly-allowance.policy.js';
import {
  monthlyIncrement,
  usagePeriodOf,
} from '../../../../../domain/policies/monthly/usage-period.policy.js';
import type { MonthlyAllowanceReader } from '../../../../ports/outbound/billing/plans/monthly-allowance-reader.port.js';
import type { DeletedOrganizationReader } from '../../../../ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { MonthlyUsageUnitOfWork } from '../../../../ports/outbound/transactions/monthly/monthly-usage-unit-of-work.port.js';
import type { RecordMonthlyUsageInput } from './record-monthly-usage.input.js';

/**
 * Adds a source event's units to the counter of its UTC month in the metric's current generation
 * when the event is at or after that generation's start. An earlier event, such as one a new durable replays from the
 * retained stream, is acknowledged without being counted. It is not idempotent by itself: the kit
 * consumer deduplicates on the event `id` and the unit of work joins that receipt transaction.
 *
 * With threshold detection (`BILLING_QUOTA_THRESHOLD_V2_ENABLED`), the same transaction reads the
 * allowance of the current plan and keeps a pending crossing when the increment moves the counter
 * from below 80 percent of a `limited` allowance to at least 80 percent. The crossing commits with
 * the increment and the receipt, so a redelivered event records nothing twice.
 *
 * An event of an organization deleted for good is acknowledged without being counted.
 *
 * @throws {MonthlyUsageError} `coverage-unknown` before the metric's start is recorded, so the kit
 * redelivers the event once the registration has recorded it.
 */
export class RecordMonthlyUsage {
  // #region Constructor
  /**
   * Receives the unit of work bound to the tenant transaction, the allowances when enabled and the
   * tombstones.
   */
  public constructor(
    private readonly counters: MonthlyUsageUnitOfWork,
    private readonly allowances: MonthlyAllowanceReader | null = null,
    private readonly tombstones?: DeletedOrganizationReader,
  ) {}
  // #endregion

  // #region Methods
  /** Validates the event, checks it against the locked start, then increments the counter. */
  public async execute(input: RecordMonthlyUsageInput): Promise<void> {
    const units = monthlyIncrement(input.units);
    const period = usagePeriodOf(input.countedAt);
    await this.counters.run(input.organizationId, async (transaction) => {
      if ((await this.tombstones?.isDeleted(input.organizationId)) === true) return;
      const start = await transaction.lockStart(input.metric);
      if (start === null) throw new MonthlyUsageError('coverage-unknown');
      if (!isMeasured(input.countedAt, start)) return;
      const used = await transaction.add(input.metric, period.start, start, units);
      if (this.allowances === null) return;

      const allowances = await this.allowances.read(input.organizationId);
      const allowance =
        input.metric === 'api-calls' ? allowances.apiCalls : allowances.automationRuns;
      if (allowance.kind !== 'limited') return;
      const crossing = monthlyThresholdCrossedAt(
        input.metric,
        period.start,
        used - units,
        used,
        allowance.limit,
      );
      if (crossing !== undefined) await transaction.recordThreshold(crossing, start);
    });
  }
  // #endregion
}

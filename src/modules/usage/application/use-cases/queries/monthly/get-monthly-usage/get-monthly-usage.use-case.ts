import { usagePeriodOf } from '../../../../../domain/policies/monthly/usage-period.policy.js';
import type { MonthlyMetering } from '../../../../models/monthly/monthly-metering.model.js';
import type { MonthlyAllowanceReader } from '../../../../ports/outbound/billing/plans/monthly-allowance-reader.port.js';
import type { MonthlyUsageReader } from '../../../../ports/outbound/persistence/monthly/monthly-usage-reader.port.js';
import type { GetMonthlyUsageInput } from './get-monthly-usage.input.js';
import type { GetMonthlyUsageOutput } from './get-monthly-usage.output.js';

/**
 * Reads the counters of the current UTC month and the allowances of the current plan
 * (`getBillingUsageInternal`). It serves only what is being measured now: while a metric's
 * metering is disabled, or before its durable has ever been registered (no `measuredSince`), the
 * counters are unavailable and the query returns null.
 */
export class GetMonthlyUsage {
  // #region Constructor
  /** Receives the counter and allowance readers, the metering flags and the clock. */
  public constructor(
    private readonly counters: MonthlyUsageReader,
    private readonly allowances: MonthlyAllowanceReader,
    private readonly metering: MonthlyMetering,
    private readonly now: () => Date,
  ) {}
  // #endregion

  // #region Methods
  /** Returns null unless both metrics are measured now; rejects when the plan is unavailable. */
  public async execute(input: GetMonthlyUsageInput): Promise<GetMonthlyUsageOutput | null> {
    if (!this.metering.apiCalls || !this.metering.automationRuns) return null;
    const period = usagePeriodOf(this.now());
    const counters = await this.counters.read(input.organizationId, period.start);
    const apiCallsSince = counters['api-calls'].measuredSince;
    const automationRunsSince = counters['automation-runs'].measuredSince;
    if (apiCallsSince === null || automationRunsSince === null) return null;
    const allowances = await this.allowances.read(input.organizationId);
    return {
      period,
      apiCalls: {
        used: counters['api-calls'].used,
        allowance: allowances.apiCalls,
        measuredSince: apiCallsSince,
      },
      automationRuns: {
        used: counters['automation-runs'].used,
        allowance: allowances.automationRuns,
        measuredSince: automationRunsSince,
      },
    };
  }
  // #endregion
}

import { usagePeriodOf } from '../../../../../domain/policies/monthly/usage-period.policy.js';
import type { MonthlyAllowanceReader } from '../../../../ports/outbound/billing/plans/monthly-allowance-reader.port.js';
import type { MonthlyUsageReader } from '../../../../ports/outbound/persistence/monthly/monthly-usage-reader.port.js';
import type { GetMonthlyUsageInput } from './get-monthly-usage.input.js';
import type { GetMonthlyUsageOutput } from './get-monthly-usage.output.js';

/**
 * Reads the counters of the current UTC month and the allowances of the current plan
 * (`getBillingUsageInternal`). A metric Billing has never started consuming has no
 * `measuredSince`, so its counters are unavailable and the query returns null.
 */
export class GetMonthlyUsage {
  // #region Constructor
  /** Receives the counter and allowance readers and the clock that selects the month. */
  public constructor(
    private readonly counters: MonthlyUsageReader,
    private readonly allowances: MonthlyAllowanceReader,
    private readonly now: () => Date,
  ) {}
  // #endregion

  // #region Methods
  /** Returns null until both metrics have been measured; rejects when the plan is unavailable. */
  public async execute(input: GetMonthlyUsageInput): Promise<GetMonthlyUsageOutput | null> {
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

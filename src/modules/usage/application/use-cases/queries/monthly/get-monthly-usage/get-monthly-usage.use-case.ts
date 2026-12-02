import type { MonthlyMetric } from '../../../../../domain/value-objects/monthly/monthly-metric.value-object.js';
import { usagePeriodOf } from '../../../../../domain/policies/monthly/usage-period.policy.js';
import type { MonthlyMetering } from '../../../../models/monthly/monthly-metering.model.js';
import type { MonthlyAllowanceReader } from '../../../../ports/outbound/billing/plans/monthly-allowance-reader.port.js';
import type { MeteringDurableReader } from '../../../../ports/outbound/messaging/monthly/metering-durable-reader.port.js';
import type { MeteringStartRegistry } from '../../../../ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { MonthlyUsageReader } from '../../../../ports/outbound/persistence/monthly/monthly-usage-reader.port.js';
import type { GetMonthlyUsageInput } from './get-monthly-usage.input.js';
import type { GetMonthlyUsageOutput } from './get-monthly-usage.output.js';

const metrics: readonly MonthlyMetric[] = ['api-calls', 'automation-runs'];

/**
 * Reads the counters of the current UTC month and the allowances of the current plan
 * (`getBillingUsageInternal`). It serves only what is being measured now: while a metric's
 * metering is disabled, or while the broker cannot confirm the metric's durable, the counters are
 * unavailable and the query returns null. Before reading, it records each metric's durable identity, so a
 * durable created later, even while the application runs, starts a new generation whose counters
 * are served; an older cached identity changes nothing.
 */
export class GetMonthlyUsage {
  // #region Constructor
  /** Receives the readers, the durable identity check, the metering flags and the clock. */
  public constructor(
    private readonly counters: MonthlyUsageReader,
    private readonly allowances: MonthlyAllowanceReader,
    private readonly durables: MeteringDurableReader,
    private readonly starts: MeteringStartRegistry,
    private readonly metering: MonthlyMetering,
    private readonly now: () => Date,
  ) {}
  // #endregion

  // #region Methods
  /** Returns null unless both metrics are measured now; rejects when the plan is unavailable. */
  public async execute(input: GetMonthlyUsageInput): Promise<GetMonthlyUsageOutput | null> {
    if (!this.metering.apiCalls || !this.metering.automationRuns) return null;
    for (const metric of metrics) {
      const identity = await this.durables.read(metric);
      if (identity === null) return null;
      await this.starts.syncStart(metric, identity);
    }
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

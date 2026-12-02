import {
  monthlyAllowanceExceeded,
  secondsUntilPeriodEnd,
} from '../../../../../domain/policies/monthly/monthly-allowance.policy.js';
import type { MonthlyAllowanceStatus } from '../../../../models/monthly/monthly-allowance-status.model.js';
import type { MonthlyMetricUsage } from '../../../../models/monthly/monthly-metric-usage.model.js';
import type { GetMonthlyUsage } from '../get-monthly-usage/get-monthly-usage.use-case.js';
import type { GetBillingQuotaStatusInput } from './get-billing-quota-status.input.js';
import type { GetBillingQuotaStatusOutput } from './get-billing-quota-status.output.js';

/**
 * Reads whether the signed organization has used up a monthly allowance
 * (`getBillingQuotaStatusInternal`). It reads the same counters and allowances as
 * `getBillingUsageInternal`: the counter of the current generation for the current UTC month and
 * the allowance of the current plan. A metric is exceeded only when its allowance is `limited` and
 * the counter has reached it. While the counters are unavailable (a metering flag off, an
 * unconfirmed durable) it returns null; it rejects when the plan cannot be read.
 */
export class GetBillingQuotaStatus {
  // #region Constructor
  /** Receives the monthly usage query and the clock. */
  public constructor(
    private readonly usage: Pick<GetMonthlyUsage, 'execute'>,
    private readonly now: () => Date,
  ) {}
  // #endregion

  // #region Methods
  /** Returns null while the counters are unavailable. */
  public async execute(
    input: GetBillingQuotaStatusInput,
  ): Promise<GetBillingQuotaStatusOutput | null> {
    const usage = await this.usage.execute({ organizationId: input.organizationId });
    if (usage === null) return null;
    const apiCalls: MonthlyAllowanceStatus = exceeded(usage.apiCalls)
      ? { exceeded: true, retryAfterSeconds: secondsUntilPeriodEnd(usage.period.end, this.now()) }
      : { exceeded: false };
    return {
      period: usage.period,
      apiCalls,
      automationRuns: { exceeded: exceeded(usage.automationRuns) },
    };
  }
  // #endregion
}

/** Applies the domain rule to a `limited` allowance only. */
function exceeded({ used, allowance }: MonthlyMetricUsage): boolean {
  return allowance.kind === 'limited' && monthlyAllowanceExceeded(used, allowance.limit);
}

import type { PlanChangeResult } from '../../../../models/subscription/plan-change-result.model.js';
import type { PlanChangeScheduler } from '../../../../ports/outbound/billing/subscription/plan-change-scheduler.port.js';
import type { ActiveUsageReader } from '../../../../ports/outbound/persistence/usage/active-usage-reader.port.js';
import type { ScheduleReturnToFreeInput } from './schedule-return-to-free.input.js';

/**
 * Supplies the verified attachment bytes Billing measures to the scheduled return to Free
 * (`scheduleBillingPlanChangeInternal`); Payments reads the active seats from Organization and
 * refuses usage above the Free limits. Without a usage baseline it answers unavailable.
 */
export class ScheduleReturnToFree {
  // #region Constructor
  /** Receives the verified usage reader and the Payments mutation. */
  public constructor(
    private readonly usage: ActiveUsageReader,
    private readonly scheduler: PlanChangeScheduler,
  ) {}
  // #endregion

  // #region Methods
  /** Reads the storage in use, then schedules under the subscription mutation reservation. */
  public async execute(input: ScheduleReturnToFreeInput): Promise<PlanChangeResult> {
    const totals = await this.usage.read(input.organizationId);
    if (totals === null) return { status: 'unavailable' };
    return this.scheduler.schedule({
      ...input,
      plan: 'free',
      storageBytesUsed: totals.storageBytes,
    });
  }
  // #endregion
}

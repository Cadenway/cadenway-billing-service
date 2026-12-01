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
  /**
   * Schedules under the subscription mutation reservation; the storage in use is read only when
   * the key is new, so a replay answers even while the usage baseline is unavailable.
   */
  public execute(input: ScheduleReturnToFreeInput): Promise<PlanChangeResult> {
    return this.scheduler.schedule({
      ...input,
      plan: 'free',
      readStorageBytesUsed: async () =>
        (await this.usage.read(input.organizationId))?.storageBytes ?? null,
    });
  }
  // #endregion
}

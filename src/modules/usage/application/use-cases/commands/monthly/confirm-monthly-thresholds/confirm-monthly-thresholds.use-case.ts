import { monthlyThresholdHolds } from '../../../../../domain/policies/monthly/monthly-allowance.policy.js';
import type { PendingMonthlyThreshold } from '../../../../models/monthly/pending-monthly-threshold.model.js';
import type { PendingMonthlyThresholdReader } from '../../../../ports/outbound/persistence/monthly/pending-monthly-threshold-reader.port.js';
import type { MonthlyThresholdUnitOfWork } from '../../../../ports/outbound/transactions/monthly/monthly-threshold-unit-of-work.port.js';
import type { ConfirmMonthlyThresholdsOutput } from './confirm-monthly-thresholds.output.js';

const batchSize = 50;

/**
 * Confirms a bounded batch of pending monthly crossings (`quota.threshold-reached.v2` of
 * `asyncapi/billing-service.yaml`). Each crossing is confirmed in its organization's transaction
 * against the counter of its own month and generation and the allowance recorded with it, never
 * against the current month or plan, so a crossing of December confirmed in January still
 * publishes December's counter. The outbox event and the settled crossing commit together. A
 * crossing already settled by another replica is skipped. One failure never stops the batch.
 */
export class ConfirmMonthlyThresholds {
  // #region Constructor
  /** Binds the system listing and the tenant confirmation transaction. */
  public constructor(
    private readonly pending: PendingMonthlyThresholdReader,
    private readonly unitOfWork: MonthlyThresholdUnitOfWork,
  ) {}
  // #endregion

  // #region Methods
  /** Returns the confirmed, discarded and failed crossings of this pass. */
  public async execute(): Promise<ConfirmMonthlyThresholdsOutput> {
    const crossings = await this.pending.list(batchSize);
    let confirmed = 0;
    let discarded = 0;
    const failed: { readonly organizationId: string; readonly error: unknown }[] = [];
    for (const crossing of crossings) {
      try {
        const outcome = await this.confirm(crossing);
        if (outcome === 'confirmed') confirmed += 1;
        else if (outcome === 'discarded') discarded += 1;
      } catch (error: unknown) {
        failed.push({ organizationId: crossing.organizationId, error });
      }
    }
    return { confirmed, discarded, failed };
  }

  private confirm({
    organizationId,
    metric,
    periodStart,
  }: PendingMonthlyThreshold): Promise<'confirmed' | 'discarded' | 'settled'> {
    return this.unitOfWork.run(organizationId, async (transaction) => {
      const crossing = await transaction.lockPending(metric, periodStart);
      if (crossing === null) return 'settled';
      const used = await transaction.counter(metric, periodStart, crossing.generationStart);
      if (!monthlyThresholdHolds(used, crossing.limit)) {
        await transaction.settle(metric, periodStart, 'discarded');
        return 'discarded';
      }
      await transaction.publish(crossing.eventVersion, {
        metric,
        used,
        limit: crossing.limit,
        thresholdPercent: 80,
        periodStart,
      });
      await transaction.settle(metric, periodStart, 'confirmed');
      return 'confirmed';
    });
  }
  // #endregion
}

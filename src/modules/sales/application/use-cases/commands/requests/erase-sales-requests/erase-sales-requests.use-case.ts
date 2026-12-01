import { salesRequestRetentionDays } from '../../../../../domain/policies/requests/sales-request-window.policy.js';
import type { SalesRequestRetention } from '../../../../ports/outbound/persistence/requests/sales-request-retention.port.js';

const batchSize = 500;

/**
 * Erases what a sales request holds about people 30 days after its event was published
 * (`submitBillingSalesRequestInternal`): first records the publication times the relay reached,
 * then erases in bounded batches. An unpublished request keeps everything.
 */
export class EraseSalesRequests {
  // #region Constructor
  /** Receives the system retention store. */
  public constructor(private readonly retention: SalesRequestRetention) {}
  // #endregion

  // #region Methods
  /** Returns the number of erased requests of this pass. */
  public async execute(): Promise<number> {
    await this.retention.markPublished(batchSize);
    return this.retention.erase(salesRequestRetentionDays, batchSize);
  }
  // #endregion
}

import type { MonthlyUsageTransaction } from './monthly-usage-transaction.port.js';

/**
 * Runs counter work in the organization's tenant transaction. The adapter joins the kit's event
 * receipt transaction when one is open, so the increment commits with the receipt or not at all.
 */
export interface MonthlyUsageUnitOfWork {
  // #region Methods
  /** Runs the work in the tenant transaction of the organization. */
  run<T>(
    organizationId: string,
    work: (transaction: MonthlyUsageTransaction) => Promise<T>,
  ): Promise<T>;
  // #endregion
}

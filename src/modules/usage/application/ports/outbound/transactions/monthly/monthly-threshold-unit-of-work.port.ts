import type { MonthlyThresholdTransaction } from './monthly-threshold-transaction.port.js';

/** Runs the confirmation of a monthly crossing in the organization's tenant transaction. */
export interface MonthlyThresholdUnitOfWork {
  // #region Methods
  /** Runs the work in the tenant transaction of the organization. */
  run<T>(
    organizationId: string,
    work: (transaction: MonthlyThresholdTransaction) => Promise<T>,
  ): Promise<T>;
  // #endregion
}

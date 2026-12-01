import type { PlanChangeRequest } from '../../../../models/subscription/plan-change-request.model.js';
import type { PlanChangeResult } from '../../../../models/subscription/plan-change-result.model.js';

/** Schedules the return to Free in Payments with the storage Usage measured. */
export interface PlanChangeScheduler {
  // #region Properties
  /** Runs Payments' subscription mutation for the owner's request. */
  readonly schedule: (input: PlanChangeRequest) => Promise<PlanChangeResult>;
  // #endregion
}

import { CURRENT_FREE_PLAN_LIMITS } from '../../../../../domain/value-objects/limits/current-free-plan-limits.value-object.js';
import { FREE_PLAN_LIMITS } from '../../../../../domain/value-objects/limits/free-plan-limits.value-object.js';

import type { GetFreePlanOutput } from './get-free-plan.output.js';

/**
 * Reads the Free allowance Billing commits: the current ten seats and 5 GB once the Free limits
 * migration is enabled, the legacy five seats and 2 GB until then. The legacy baseline is always
 * returned for version zero.
 */
export class GetFreePlan {
  // #region Constructor
  /** Receives whether Organization and Storage accept the current Free limits. */
  public constructor(private readonly currentLimitsEnabled: boolean = false) {}
  // #endregion

  // #region Methods
  /** Returns the immutable limits of the Free plan. */
  public execute(): GetFreePlanOutput {
    const limits = this.currentLimitsEnabled ? CURRENT_FREE_PLAN_LIMITS : FREE_PLAN_LIMITS;
    return {
      id: 'free',
      seats: limits.seats,
      storageBytes: limits.storageBytes,
      legacy: { seats: FREE_PLAN_LIMITS.seats, storageBytes: FREE_PLAN_LIMITS.storageBytes },
      accepted: [
        { seats: FREE_PLAN_LIMITS.seats, storageBytes: FREE_PLAN_LIMITS.storageBytes },
        {
          seats: CURRENT_FREE_PLAN_LIMITS.seats,
          storageBytes: CURRENT_FREE_PLAN_LIMITS.storageBytes,
        },
      ],
    };
  }
  // #endregion
}

import { decidePlanChangeCancellation } from '../../../../../domain/policies/subscriptions/subscription-mutation.policy.js';
import type { MutationResult } from '../../../../models/subscriptions/mutation-result.model.js';
import type { SubscriptionMutationRunner } from '../../../../services/subscriptions/subscription-mutation-runner.service.js';
import type { CancelBillingPlanChangeInput } from './cancel-billing-plan-change.input.js';

/**
 * Removes the scheduled end of the subscription (`cancelBillingPlanChangeInternal`). Without a
 * scheduled change it answers `204` with the current version; the entitlement never changes.
 */
export class CancelBillingPlanChange {
  // #region Constructor
  /** Binds the mutation protocol. */
  public constructor(private readonly runner: SubscriptionMutationRunner) {}
  // #endregion

  // #region Methods
  /** Runs the request under the subscription mutation reservation. */
  public execute(input: CancelBillingPlanChangeInput): Promise<MutationResult> {
    return this.runner.run(
      {
        organizationId: input.organizationId,
        actorId: input.actorId,
        operation: 'cancel-plan-change',
        idempotencyKey: input.idempotencyKey,
        body: '{}',
        ifMatch: input.ifMatch,
      },
      () => Promise.resolve(0),
      (state) => decidePlanChangeCancellation(state.record),
      () => 0,
    );
  }
  // #endregion
}

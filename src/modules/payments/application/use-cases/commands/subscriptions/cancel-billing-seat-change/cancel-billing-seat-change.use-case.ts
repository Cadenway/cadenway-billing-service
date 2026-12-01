import { decideSeatChangeCancellation } from '../../../../../domain/policies/subscriptions/subscription-mutation.policy.js';
import type { MutationResult } from '../../../../models/subscriptions/mutation-result.model.js';
import type { SubscriptionMutationRunner } from '../../../../services/subscriptions/subscription-mutation-runner.service.js';
import type { CancelBillingSeatChangeInput } from './cancel-billing-seat-change.input.js';

/**
 * Removes the scheduled seat decrease (`cancelBillingSeatChangeInternal`). Without one it answers
 * `204` with the current version; the entitlement never changes.
 */
export class CancelBillingSeatChange {
  // #region Constructor
  /** Binds the mutation protocol. */
  public constructor(private readonly runner: SubscriptionMutationRunner) {}
  // #endregion

  // #region Methods
  /** Runs the request under the subscription mutation reservation. */
  public execute(input: CancelBillingSeatChangeInput): Promise<MutationResult> {
    return this.runner.run(
      {
        organizationId: input.organizationId,
        actorId: input.actorId,
        operation: 'cancel-seat-change',
        idempotencyKey: input.idempotencyKey,
        body: '{}',
        ifMatch: input.ifMatch,
      },
      () => Promise.resolve(0),
      (state, _checkoutPending, seatsInUse) =>
        decideSeatChangeCancellation(state.record, seatsInUse),
      () => 0,
    );
  }
  // #endregion
}

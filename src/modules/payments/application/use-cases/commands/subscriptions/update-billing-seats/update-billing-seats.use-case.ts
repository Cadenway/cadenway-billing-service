import { decideSeatChange } from '../../../../../domain/policies/subscriptions/subscription-mutation.policy.js';
import type { MutationResult } from '../../../../models/subscriptions/mutation-result.model.js';
import type { ActiveSeatReader } from '../../../../ports/outbound/providers/subscriptions/active-seat-reader.port.js';
import type { SubscriptionMutationRunner } from '../../../../services/subscriptions/subscription-mutation-runner.service.js';
import type { UpdateBillingSeatsInput } from './update-billing-seats.input.js';

/**
 * Changes the billed seats (`updateBillingSeatsInternal`): an increase now with prorations, a
 * decrease scheduled for the renewal, the current quantity removes a scheduled decrease. The
 * active seats come from Organization, read outside any transaction for a new key only.
 */
export class UpdateBillingSeats {
  // #region Constructor
  /** Binds the mutation protocol, Organization's seat count and the seat decrease gate. */
  public constructor(
    private readonly runner: SubscriptionMutationRunner,
    private readonly seats: ActiveSeatReader,
    private readonly decreaseEnabled: boolean,
  ) {}
  // #endregion

  // #region Methods
  /** Runs the request under the subscription mutation reservation. */
  public execute(input: UpdateBillingSeatsInput): Promise<MutationResult> {
    return this.runner.run(
      {
        organizationId: input.organizationId,
        actorId: input.actorId,
        operation: 'update-seats',
        idempotencyKey: input.idempotencyKey,
        body: JSON.stringify({ quantity: input.quantity }),
        ifMatch: input.ifMatch,
      },
      () => this.seats.read(input.organizationId),
      (state, checkoutPending, seatsInUse) =>
        decideSeatChange(state.record, {
          quantity: input.quantity,
          seatsInUse,
          checkoutPending,
          decreaseEnabled: this.decreaseEnabled,
        }),
      (seatsInUse) => seatsInUse,
    );
  }
  // #endregion
}

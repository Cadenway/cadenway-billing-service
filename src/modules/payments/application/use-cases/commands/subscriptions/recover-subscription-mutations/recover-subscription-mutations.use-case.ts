import type { SubscriptionMutationUnitOfWork } from '../../../../ports/outbound/transactions/subscriptions/subscription-mutation-unit-of-work.port.js';
import type { SubscriptionMutationRunner } from '../../../../services/subscriptions/subscription-mutation-runner.service.js';

/** Reservations a recovery pass handles at most. */
const batchSize = 20;

/**
 * Recovers subscription mutation reservations whose lease expired, one claim at a time: inside
 * Stripe's idempotency window it resends the stored request with the same provider key, past it
 * it reconciles from a Stripe read. Billing's worker runs it often enough to claim every expired
 * reservation within one hour of its creation.
 */
export class RecoverSubscriptionMutations {
  // #region Constructor
  /** Binds the reservation store and the mutation protocol. */
  public constructor(
    private readonly work: Pick<SubscriptionMutationUnitOfWork, 'findExpired'>,
    private readonly runner: Pick<SubscriptionMutationRunner, 'recover'>,
  ) {}
  // #endregion

  // #region Methods
  /** Returns how many reservations this pass attempted; a failure leaves the others for later. */
  public async execute(): Promise<number> {
    const expired = await this.work.findExpired(batchSize);
    for (const { organizationId, reservationId } of expired) {
      await this.runner.recover(organizationId, reservationId).catch(() => undefined);
    }
    return expired.length;
  }
  // #endregion
}

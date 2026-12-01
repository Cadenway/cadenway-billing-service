import type { SubscriptionMutationUnitOfWork } from '../../../../ports/outbound/transactions/subscriptions/subscription-mutation-unit-of-work.port.js';
import type { SubscriptionMutationRunner } from '../../../../services/subscriptions/subscription-mutation-runner.service.js';
import type { SubscriptionRecordBackfill } from '../../../../services/subscriptions/subscription-record-backfill.service.js';

/** Reservations and missing records a recovery pass handles at most. */
const batchSize = 20;

/**
 * Recovers subscription mutation reservations whose lease expired, one claim at a time: inside
 * Stripe's idempotency window it resends the stored request with the same provider key, past it
 * it reconciles from a Stripe read. Billing's worker runs it often enough to claim every expired
 * reservation within one hour of its creation. Each pass also creates, from Stripe, the records
 * of a bounded batch of Team subscriptions settled before records existed; it resumes where the
 * previous pass stopped because a created record leaves the batch.
 */
export class RecoverSubscriptionMutations {
  // #region Properties
  /** Last organization of the previous backfill batch, `null` to start from the beginning. */
  private backfillCursor: string | null = null;
  // #endregion

  // #region Constructor
  /** Binds the reservation store, the mutation protocol and the record backfill. */
  public constructor(
    private readonly work: Pick<SubscriptionMutationUnitOfWork, 'findExpired'>,
    private readonly runner: Pick<SubscriptionMutationRunner, 'recover'>,
    private readonly backfill?: Pick<SubscriptionRecordBackfill, 'findMissing' | 'ensure'>,
  ) {}
  // #endregion

  // #region Methods
  /** Returns how many reservations and records this pass attempted; failures wait for later. */
  public async execute(): Promise<number> {
    const expired = await this.work.findExpired(batchSize);
    for (const { organizationId, reservationId } of expired) {
      await this.runner.recover(organizationId, reservationId).catch(() => undefined);
    }
    const missing = (await this.backfill?.findMissing(this.backfillCursor, batchSize)) ?? [];
    for (const organizationId of missing) {
      await this.backfill?.ensure(organizationId).catch(() => false);
    }
    // The cursor moves past failed organizations, so they never hold back later ones; they are
    // tried again on the next round through the list.
    this.backfillCursor = missing.length < batchSize ? null : (missing.at(-1) ?? null);
    return expired.length + missing.length;
  }
  // #endregion
}

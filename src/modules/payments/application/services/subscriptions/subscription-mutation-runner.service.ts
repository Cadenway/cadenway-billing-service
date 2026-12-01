import { resolveMutationOutcome } from '../../../domain/policies/subscriptions/mutation-outcome.policy.js';
import { syncSubscriptionRecord } from '../../../domain/policies/subscriptions/subscription-record-sync.policy.js';
import type { MutationDecision } from '../../../domain/value-objects/subscriptions/mutation-decision.value-object.js';
import type { SubscriptionMutation } from '../../../domain/value-objects/subscriptions/subscription-mutation.value-object.js';
import type { CommittedSubscription } from '../../models/subscriptions/committed-subscription.model.js';
import type { MutationClaim } from '../../models/subscriptions/mutation-claim.model.js';
import type { MutationRequest } from '../../models/subscriptions/mutation-request.model.js';
import type { MutationReservation } from '../../models/subscriptions/mutation-reservation.model.js';
import type { MutationResponse } from '../../models/subscriptions/mutation-response.model.js';
import type { MutationResult } from '../../models/subscriptions/mutation-result.model.js';
import type { SubscriptionMutationProvider } from '../../ports/outbound/providers/subscriptions/subscription-mutation-provider.port.js';
import type { SubscriptionMutationUnitOfWork } from '../../ports/outbound/transactions/subscriptions/subscription-mutation-unit-of-work.port.js';
import {
  committedResponse,
  decisionResponse,
  unavailableResponse,
} from './subscription-mutation-response.service.js';
import type { SubscriptionRecordBackfill } from './subscription-record-backfill.service.js';

/**
 * Stripe keeps an idempotency key for 24 hours; Billing resends only inside a margin under it and
 * reconciles by reading Stripe past it.
 */
const resendWindowMs = 23 * 60 * 60 * 1_000;

/** Seats in use Billing read when it accepted a seat change. */
function seatsInUseOf(mutation: SubscriptionMutation): number {
  return 'seatsInUse' in mutation ? mutation.seatsInUse : 0;
}

/**
 * Runs the subscription mutation protocol of `openapi/internal/billing-service.yaml`: reserve
 * the record in one transaction, call Stripe outside any transaction with the provider key of
 * the idempotency record, read the subscription back and commit under the same generation. An
 * uncertain Stripe outcome keeps the reservation and answers `503 billing.unavailable`; only a
 * retry with the same key or the recovery worker resolves it, after its lease expired.
 */
export class SubscriptionMutationRunner {
  // #region Constructor
  /** Binds the reservation transactions, Stripe and the clock. */
  public constructor(
    private readonly work: SubscriptionMutationUnitOfWork,
    private readonly provider: SubscriptionMutationProvider,
    private readonly now: () => Date = () => new Date(),
    private readonly backfill?: Pick<SubscriptionRecordBackfill, 'ensure'>,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Replays, resumes or reserves an owner request. `prepare` reads what the decision needs
   * outside any transaction, only for a new key; `null` answers `503 billing.unavailable`.
   */
  public async run<T>(
    request: MutationRequest,
    prepare: () => Promise<T | null>,
    decide: (state: CommittedSubscription, checkoutPending: boolean, input: T) => MutationDecision,
    seatsInUse: (input: T) => number,
  ): Promise<MutationResult> {
    const resumed = await this.work.resume(request);
    if (resumed.status !== 'new') return this.settle(resumed);

    const input = await prepare();
    if (input === null) return { status: 'response', response: unavailableResponse };
    const reserve = (): Promise<MutationReservation> =>
      this.work.reserve(
        request,
        (state, checkoutPending) => decide(state, checkoutPending, input),
        (decision, state) =>
          decisionResponse(request.operation, decision, state, seatsInUse(input)),
      );
    let reservation = await reserve();
    // A Team subscription settled before records existed gets its record from Stripe first.
    if (
      reservation.status === 'unavailable' &&
      this.backfill !== undefined &&
      (await this.backfill.ensure(request.organizationId).catch(() => false))
    ) {
      reservation = await reserve();
    }
    return this.settle(reservation);
  }

  /**
   * Runs a Billing system change (seat coverage) under the same reservation protocol, with the
   * Billing system actor; a held record is left to its holder and retried by the next pass.
   */
  public async runSystem(
    organizationId: string,
    decide: (state: CommittedSubscription) => MutationDecision,
  ): Promise<'applied' | 'unchanged' | 'deferred'> {
    const reservation = await this.work.reserveSystem(organizationId, decide);
    if (reservation.status === 'unchanged') return 'unchanged';
    if (reservation.status !== 'claimed') return 'deferred';
    const response = await this.execute(reservation.claim);
    return response.kind === 'ok' ? 'applied' : 'deferred';
  }

  /** Recovers a reservation whose lease expired, as the recovery worker does. */
  public async recover(organizationId: string, reservationId: string): Promise<MutationResponse> {
    const claim = await this.work.recover(organizationId, reservationId);
    if (claim === null) return unavailableResponse;
    return this.execute(claim);
  }

  /** Maps a reservation to the request's result, executing a claim. */
  private async settle(reservation: MutationReservation): Promise<MutationResult> {
    switch (reservation.status) {
      case 'claimed':
        return { status: 'response', response: await this.execute(reservation.claim) };
      case 'replay':
        return { status: 'response', response: reservation.response };
      case 'version-mismatch':
        return { status: 'version-mismatch', version: reservation.version };
      default:
        return { status: reservation.status };
    }
  }

  /**
   * Inside Stripe's idempotency window the holder sends the stored request again; past it, it
   * never resends and commits only what a Stripe read proves, resolving the request as failed
   * otherwise. Billing never resolves an uncertain reservation without such a read.
   */
  private async execute(claim: MutationClaim): Promise<MutationResponse> {
    const withinWindow = this.now().getTime() - claim.createdAt.getTime() < resendWindowMs;
    let refused = false;
    if (withinWindow) {
      const sent = await this.provider
        .apply({
          mutation: claim.mutation,
          providerKey: claim.providerKey,
          deadline: claim.leaseExpiresAt,
        })
        .catch(() => 'uncertain' as const);
      if (sent === 'uncertain') return unavailableResponse;
      refused = sent === 'refused';
    }

    let observed;
    try {
      observed = await this.provider.observe(claim.mutation.subscriptionId, claim.leaseExpiresAt);
    } catch {
      // Without a read, a refusal after an earlier successful step stays reserved for recovery,
      // which resends the same requests (replayed by Stripe) and reads again.
      return unavailableResponse;
    }
    const outcome = refused
      ? ({ kind: 'absent' } as const)
      : resolveMutationOutcome(claim.state.record, claim.mutation, observed);
    if (outcome.kind === 'absent') {
      if (refused || !withinWindow) {
        // A refusal can follow a successful step (a schedule released or created): commit what
        // Stripe shows before resolving the request as failed.
        const sync = syncSubscriptionRecord(
          claim.state.record,
          observed,
          claim.state.entitlement.plan,
        );
        await (sync === null
          ? this.work.resolve(claim, unavailableResponse)
          : this.work.resolve(claim, unavailableResponse, sync));
      }
      return unavailableResponse;
    }
    const operation = claim.operation;
    const seats = seatsInUseOf(claim.mutation);
    const committed = await this.work.commit(claim, outcome, (state) =>
      operation === null
        ? { kind: 'ok', status: 204, version: state.record.version, body: null }
        : committedResponse(operation, state, seats),
    );
    return committed ?? unavailableResponse;
  }
  // #endregion
}

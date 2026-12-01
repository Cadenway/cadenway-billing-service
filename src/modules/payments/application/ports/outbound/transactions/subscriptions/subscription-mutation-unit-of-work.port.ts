import type { RecordSync } from '../../../../../domain/policies/subscriptions/subscription-record-sync.policy.js';
import type { MutationDecision } from '../../../../../domain/value-objects/subscriptions/mutation-decision.value-object.js';
import type { MutationOutcome } from '../../../../../domain/value-objects/subscriptions/mutation-outcome.value-object.js';
import type { CommittedSubscription } from '../../../../models/subscriptions/committed-subscription.model.js';
import type { MutationClaim } from '../../../../models/subscriptions/mutation-claim.model.js';
import type { MutationRequest } from '../../../../models/subscriptions/mutation-request.model.js';
import type { MutationReservation } from '../../../../models/subscriptions/mutation-reservation.model.js';
import type { MutationResponse } from '../../../../models/subscriptions/mutation-response.model.js';

/**
 * Tenant transactions of the subscription mutation protocol. Each method locks the subscription
 * record row, never holds a transaction over a Stripe call, and checks the reservation and its
 * generation before writing.
 */
export interface SubscriptionMutationUnitOfWork {
  // #region Properties
  /**
   * Finds the idempotency record of the request: a stored response replays, another body is a
   * reused key, a running holder is in progress, and a pending request whose lease expired is
   * claimed again (generation plus one, renewed lease). `new` when the key has no live record.
   */
  readonly resume: (
    request: MutationRequest,
  ) => Promise<MutationReservation | { readonly status: 'new' }>;

  /**
   * Under the record lock, rechecks the idempotency record, compares `If-Match`, refuses while
   * another reservation holds the record, then applies the decision: a refusal or no change is
   * stored as the response, a mutation is reserved with its provider key and lease.
   */
  readonly reserve: (
    request: MutationRequest,
    decide: (state: CommittedSubscription, checkoutPending: boolean) => MutationDecision,
    respond: (decision: MutationDecision, state: CommittedSubscription) => MutationResponse,
  ) => Promise<MutationReservation>;

  /**
   * Reserves the record for a Billing system change (seat coverage), without idempotency
   * record: the provider key derives from the reservation. A held record answers
   * `change-in-progress`; no change answers `unchanged` and drops a spent renewal floor.
   */
  readonly reserveSystem: (
    organizationId: string,
    decide: (state: CommittedSubscription) => MutationDecision,
  ) => Promise<
    | { readonly status: 'claimed'; readonly claim: MutationClaim }
    | { readonly status: 'unchanged' | 'change-in-progress' | 'unavailable' }
  >;

  /**
   * Commits the next record, the entitlement and its events when they change, the response and
   * the resolution of the reservation, only while the claim's generation still holds it.
   * Returns `null` when the claim was fenced out.
   */
  readonly commit: (
    claim: MutationClaim,
    outcome: Extract<MutationOutcome, { readonly kind: 'present' }>,
    respond: (state: CommittedSubscription) => MutationResponse,
  ) => Promise<MutationResponse | null>;

  /**
   * Resolves the reservation and records the request as failed. With `observed`, it first
   * commits the record Stripe showed after a partial change (a schedule released or created
   * before a later step was refused), with `subscription.changed.v2` from the claim's actor.
   */
  readonly resolve: (
    claim: MutationClaim,
    response: MutationResponse,
    observed?: RecordSync,
  ) => Promise<boolean>;

  /** Lists reservations whose lease expired, oldest first, across organizations. */
  readonly findExpired: (
    limit: number,
  ) => Promise<readonly { readonly organizationId: string; readonly reservationId: string }[]>;

  /** Claims an expired reservation for recovery; `null` when it is held, resolved or replaced. */
  readonly recover: (
    organizationId: string,
    reservationId: string,
  ) => Promise<MutationClaim | null>;
  // #endregion
}

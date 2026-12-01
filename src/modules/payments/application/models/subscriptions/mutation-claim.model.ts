import type { SubscriptionMutation } from '../../../domain/value-objects/subscriptions/subscription-mutation.value-object.js';
import type { CommittedSubscription } from './committed-subscription.model.js';
import type { MutationRequest } from './mutation-request.model.js';

/** A held subscription mutation reservation, fenced by its generation. */
export interface MutationClaim {
  // #region Properties
  /** Organization whose record holds the reservation. */
  readonly organizationId: string;

  /** Reservation identity. */
  readonly reservationId: string;

  /** Fencing generation this holder owns. */
  readonly generation: number;

  /** Owner operation that reserved the record, `null` for a Billing system change. */
  readonly operation: MutationRequest['operation'] | null;

  /** Idempotency record of the owner request, `null` for a Billing system change. */
  readonly requestId: string | null;

  /** Owner who requested the change, `null` for the Billing system actor. */
  readonly actorId: string | null;

  /** Stripe idempotency key derived from the idempotency record or the reservation. */
  readonly providerKey: string;

  /** Intended Stripe change. */
  readonly mutation: SubscriptionMutation;

  /** When the reservation was created; Stripe keeps idempotency keys for 24 hours. */
  readonly createdAt: Date;

  /** When this holder's lease ends; no Stripe call starts after it. */
  readonly leaseExpiresAt: Date;

  /** Committed state when the claim was taken. */
  readonly state: CommittedSubscription;
  // #endregion
}

import type { CheckoutReference } from '../../../../models/erasure/checkout-reference.model.js';
import type { DeletionStripe } from '../../../../models/erasure/deletion-stripe.model.js';
import type { OpenCheckout } from '../../../../models/erasure/open-checkout.model.js';
import type { DeletedOrganizationReader } from '../../../../ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { OrganizationPaymentsErasure } from '../../../../ports/outbound/transactions/erasure/organization-payments-erasure.port.js';
import type { CancelDeletedOrganizationSubscriptionInput } from './cancel-deleted-organization-subscription.input.js';
import type { CancelDeletedOrganizationSubscriptionOutput } from './cancel-deleted-organization-subscription.output.js';

/** Stripe statuses of a subscription that no longer bills. */
const endedStatuses: ReadonlySet<string> = new Set(['canceled', 'incomplete_expired']);

/**
 * Bound of the Stripe calls of one attempt; each subscription call keeps the 30-second client
 * timeout of the mutation protocol and none starts with less than 35 seconds left.
 */
const attemptMs = 3 * 60 * 1_000;

/**
 * A Checkout session cannot outlive its absolute expiry; past it with this margin, a reservation
 * whose session Stripe cannot find never opened one.
 */
const expiryMarginMs = 5 * 60 * 1_000;

/** How one open Checkout ended. */
type CheckoutEnd =
  | { readonly status: 'ended'; readonly sessionId: string | null }
  | {
      readonly status: 'completed';
      readonly sessionId: string;
      readonly customerId: string;
      readonly subscriptionId: string;
    }
  | { readonly status: 'uncertain'; readonly sessionId: string | null };

/**
 * Ends the Stripe billing of an organization deleted for good (`openapi/internal/billing-service.yaml`,
 * "Deletion of an organization"): it expires every Checkout session of the organization still
 * open, cancels at once, without proration or refund, the bound subscription and the subscription
 * of any Checkout that completed meanwhile, and keeps the invoices at Stripe. It is serialized
 * with the subscription mutations: it waits while a reservation is unresolved, and the tombstone
 * refuses every new reservation of the organization. Every Stripe request carries an idempotency
 * key derived from the deletion, so a retry inside Stripe's 24-hour window replays it; past it, a
 * repeated request on an ended session or subscription is refused and the read decides. Only
 * Stripe reads showing every session and subscription ended complete it.
 */
export class CancelDeletedOrganizationSubscription {
  // #region Constructor
  /** Receives the deletion state, Stripe, the tombstones and the clock. */
  public constructor(
    private readonly store: Pick<OrganizationPaymentsErasure, 'readDeletionState'>,
    private readonly stripe: DeletionStripe | null,
    private readonly tombstones: Pick<DeletedOrganizationReader, 'isDeleted'>,
    private readonly now: () => Date = () => new Date(),
  ) {}
  // #endregion

  // #region Methods
  /**
   * Ends the open Checkouts and the subscriptions of the deleted organization.
   *
   * @throws {Error} When the organization has no tombstone: a live subscription is never cancelled.
   */
  public async execute(
    input: CancelDeletedOrganizationSubscriptionInput,
  ): Promise<CancelDeletedOrganizationSubscriptionOutput> {
    if (!(await this.tombstones.isDeleted(input.organizationId))) {
      throw new Error('Only the subscription of a deleted organization is cancelled.');
    }
    const state = await this.store.readDeletionState(input.organizationId);
    if (state.kind === 'reserved') return { status: 'deferred', customerId: null, checkouts: [] };
    const { binding, openCheckouts } = state;
    let customerId = binding?.customerId ?? null;
    if (binding === null && openCheckouts.length === 0) {
      return { status: 'unbound', customerId, checkouts: state.checkouts };
    }
    if (this.stripe === null) {
      return { status: 'deferred', customerId, checkouts: state.checkouts };
    }

    const key = `billing_deletion_${input.erasureKey}`;
    const deadline = new Date(this.now().getTime() + attemptMs);
    const learned = new Map<string, string>();
    const subscriptions = new Set<string>(binding === null ? [] : [binding.subscriptionId]);
    let deferred = false;
    for (const checkout of openCheckouts) {
      const end = await this.endCheckout(this.stripe, checkout, key).catch((): CheckoutEnd => ({
        status: 'uncertain',
        sessionId: checkout.sessionId,
      }));
      if (end.sessionId !== null) learned.set(checkout.providerKey, end.sessionId);
      if (end.status === 'uncertain') deferred = true;
      if (end.status === 'completed') {
        subscriptions.add(end.subscriptionId);
        customerId ??= end.customerId;
      }
    }
    for (const subscriptionId of subscriptions) {
      if (!(await this.cancel(this.stripe, subscriptionId, key, deadline))) deferred = true;
    }
    const checkouts: CheckoutReference[] = state.checkouts.map((checkout) => ({
      providerKey: checkout.providerKey,
      sessionId: checkout.sessionId ?? learned.get(checkout.providerKey) ?? null,
    }));
    return { status: deferred ? 'deferred' : 'cancelled', customerId, checkouts };
  }

  /** Expires an open session, or reports the subscription of a session that completed. */
  private async endCheckout(
    stripe: DeletionStripe,
    checkout: OpenCheckout,
    key: string,
  ): Promise<CheckoutEnd> {
    let sessionId = checkout.sessionId;
    if (sessionId === null) {
      if (checkout.target === null) return { status: 'uncertain', sessionId: null };
      const found = await stripe.checkouts.find(checkout.target);
      if (found.status !== 'found') {
        if (found.status === 'unknown') return { status: 'uncertain', sessionId: null };
        // Only Stripe's complete answer that no session exists, once none could still be
        // created or completed, closes the reservation; anything else waits.
        const expiresAt = checkout.target.expiresAt;
        const closed =
          expiresAt !== undefined && expiresAt * 1_000 + expiryMarginMs < this.now().getTime();
        return { status: closed ? 'ended' : 'uncertain', sessionId: null };
      }
      sessionId = found.sessionId;
    }
    let session = await stripe.checkouts.read(sessionId);
    if (session.status === 'pending') {
      const expired = await stripe.checkouts.expire(sessionId, `${key}:${sessionId}:expire`);
      if (expired === 'uncertain') return { status: 'uncertain', sessionId };
      // A session that completed before the expiry is read again either way.
      session = await stripe.checkouts.read(sessionId);
    }
    if (session.status === 'pending') return { status: 'uncertain', sessionId };
    if (session.status === 'expired') return { status: 'ended', sessionId };
    return {
      status: 'completed',
      sessionId,
      customerId: session.customerId,
      subscriptionId: session.subscriptionId,
    };
  }

  /** Cancels a subscription and returns whether Stripe shows it ended. */
  private async cancel(
    stripe: DeletionStripe,
    subscriptionId: string,
    key: string,
    deadline: Date,
  ): Promise<boolean> {
    const sent = await stripe.subscriptions
      .cancel({ subscriptionId, providerKey: `${key}:${subscriptionId}`, deadline })
      .catch(() => 'uncertain' as const);
    if (sent === 'uncertain') return false;
    const status = await stripe.subscriptions
      .readStatus(subscriptionId, deadline)
      .catch(() => null);
    return status !== null && endedStatuses.has(status);
  }
  // #endregion
}

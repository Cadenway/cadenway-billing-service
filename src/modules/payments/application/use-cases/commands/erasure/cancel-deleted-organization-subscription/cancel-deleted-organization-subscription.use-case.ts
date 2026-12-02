import type { DeletedOrganizationReader } from '../../../../ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { SubscriptionCancellationProvider } from '../../../../ports/outbound/providers/subscriptions/subscription-cancellation-provider.port.js';
import type { OrganizationPaymentsErasure } from '../../../../ports/outbound/transactions/erasure/organization-payments-erasure.port.js';
import type { CancelDeletedOrganizationSubscriptionInput } from './cancel-deleted-organization-subscription.input.js';
import type { CancelDeletedOrganizationSubscriptionOutput } from './cancel-deleted-organization-subscription.output.js';

/** Stripe statuses of a subscription that no longer bills. */
const endedStatuses: ReadonlySet<string> = new Set(['canceled', 'incomplete_expired']);

/**
 * Bound of the Stripe calls of one attempt; each call keeps the 30-second client timeout of the
 * mutation protocol and none starts with less than 35 seconds left.
 */
const attemptMs = 3 * 60 * 1_000;

/**
 * Cancels the Stripe subscription of an organization deleted for good, at once, without proration
 * or refund, and keeps its invoices at Stripe (`openapi/internal/billing-service.yaml`, "Deletion
 * of an organization"). It is serialized with the subscription mutations: it waits while a
 * reservation is unresolved, and the tombstone refuses every new reservation of the organization.
 * The provider key derives from the deletion, so a retry inside Stripe's 24-hour window replays
 * the same request; past it, a repeated cancellation of an ended subscription is refused and the
 * status read decides. Only a Stripe read showing the subscription ended completes it.
 */
export class CancelDeletedOrganizationSubscription {
  // #region Constructor
  /** Receives the binding read, Stripe (`null` without a configured key), the tombstones and the clock. */
  public constructor(
    private readonly store: Pick<OrganizationPaymentsErasure, 'readBinding'>,
    private readonly stripe: SubscriptionCancellationProvider | null,
    private readonly tombstones: Pick<DeletedOrganizationReader, 'isDeleted'>,
    private readonly now: () => Date = () => new Date(),
  ) {}
  // #endregion

  // #region Methods
  /**
   * Ends the bound subscription of the deleted organization.
   *
   * @throws {Error} When the organization has no tombstone: a live subscription is never cancelled.
   */
  public async execute(
    input: CancelDeletedOrganizationSubscriptionInput,
  ): Promise<CancelDeletedOrganizationSubscriptionOutput> {
    if (!(await this.tombstones.isDeleted(input.organizationId))) {
      throw new Error('Only the subscription of a deleted organization is cancelled.');
    }
    const binding = await this.store.readBinding(input.organizationId);
    if (binding.kind === 'unbound') return { status: 'unbound', customerId: null };
    if (binding.kind === 'reserved' || this.stripe === null) {
      return { status: 'deferred', customerId: null };
    }
    const deadline = new Date(this.now().getTime() + attemptMs);
    const sent = await this.stripe
      .cancel({
        subscriptionId: binding.subscriptionId,
        providerKey: `billing_deletion_${input.erasureKey}`,
        deadline,
      })
      .catch(() => 'uncertain' as const);
    if (sent === 'uncertain') return { status: 'deferred', customerId: binding.customerId };
    const status = await this.stripe.readStatus(binding.subscriptionId, deadline).catch(() => null);
    return {
      status: status !== null && endedStatuses.has(status) ? 'cancelled' : 'deferred',
      customerId: binding.customerId,
    };
  }
  // #endregion
}

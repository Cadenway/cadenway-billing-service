import { describe, expect, it, vi } from 'vitest';

import type { SubscriptionCancellationProvider } from '../../../../ports/outbound/providers/subscriptions/subscription-cancellation-provider.port.js';
import type { OrganizationPaymentsErasure } from '../../../../ports/outbound/transactions/erasure/organization-payments-erasure.port.js';
import { CancelDeletedOrganizationSubscription } from './cancel-deleted-organization-subscription.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
/** Id of `organization.deleted.v1` of Atelier Nord. */
const erasureKey = '019b7a10-2b3c-7d4e-8f5a-6b7c8d9e0f23';
const now = new Date('2027-01-01T10:00:10Z');
const bound = {
  kind: 'bound',
  customerId: 'cus_atelier_nord',
  subscriptionId: 'sub_atelier_nord',
} as const;

function stripe(
  sent: Awaited<ReturnType<SubscriptionCancellationProvider['cancel']>>,
  status: string | Error,
) {
  return {
    cancel: vi.fn<SubscriptionCancellationProvider['cancel']>(() => Promise.resolve(sent)),
    readStatus: vi.fn<SubscriptionCancellationProvider['readStatus']>(() =>
      status instanceof Error ? Promise.reject(status) : Promise.resolve(status),
    ),
  };
}

function cancellation(
  binding: Awaited<ReturnType<OrganizationPaymentsErasure['readBinding']>>,
  provider: SubscriptionCancellationProvider | null,
  deleted = true,
): CancelDeletedOrganizationSubscription {
  return new CancelDeletedOrganizationSubscription(
    { readBinding: () => Promise.resolve(binding) },
    provider,
    { isDeleted: () => Promise.resolve(deleted) },
    () => now,
  );
}

describe('CancelDeletedOrganizationSubscription', () => {
  it('cancels at once with the key of the deletion and completes on a canceled status', async () => {
    const provider = stripe('applied', 'canceled');
    await expect(
      cancellation(bound, provider).execute({ organizationId: atelierNordId, erasureKey }),
    ).resolves.toEqual({ status: 'cancelled', customerId: 'cus_atelier_nord' });
    expect(provider.cancel).toHaveBeenCalledExactlyOnceWith({
      subscriptionId: 'sub_atelier_nord',
      providerKey: `billing_deletion_${erasureKey}`,
      deadline: new Date(now.getTime() + 180_000),
    });
  });

  it('completes when Stripe refuses to cancel a subscription it already ended', async () => {
    await expect(
      cancellation(bound, stripe('refused', 'canceled')).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toEqual({ status: 'cancelled', customerId: 'cus_atelier_nord' });
  });

  it('defers while the outcome is uncertain or the subscription still bills', async () => {
    for (const provider of [
      stripe('uncertain', 'canceled'),
      stripe('applied', 'active'),
      stripe('refused', 'past_due'),
      stripe('applied', new Error('timeout')),
    ]) {
      await expect(
        cancellation(bound, provider).execute({ organizationId: atelierNordId, erasureKey }),
      ).resolves.toEqual({ status: 'deferred', customerId: 'cus_atelier_nord' });
    }
  });

  it('waits for an unresolved subscription mutation without calling Stripe', async () => {
    const provider = stripe('applied', 'canceled');
    await expect(
      cancellation({ kind: 'reserved' }, provider).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toEqual({ status: 'deferred', customerId: null });
    expect(provider.cancel).not.toHaveBeenCalled();
  });

  it('has nothing to cancel without a binding, even without a Stripe key', async () => {
    await expect(
      cancellation({ kind: 'unbound' }, null).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toEqual({ status: 'unbound', customerId: null });
    await expect(
      cancellation(bound, null).execute({ organizationId: atelierNordId, erasureKey }),
    ).resolves.toEqual({ status: 'deferred', customerId: null });
  });

  it('never cancels the subscription of an organization without a tombstone', async () => {
    const provider = stripe('applied', 'canceled');
    await expect(
      cancellation(bound, provider, false).execute({ organizationId: atelierNordId, erasureKey }),
    ).rejects.toThrow();
    expect(provider.cancel).not.toHaveBeenCalled();
  });
});

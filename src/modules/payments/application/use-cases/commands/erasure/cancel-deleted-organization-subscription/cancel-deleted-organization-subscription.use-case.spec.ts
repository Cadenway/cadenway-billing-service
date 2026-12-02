import { describe, expect, it, vi } from 'vitest';

import type { StripeCheckoutSession } from '../../../../models/checkout/stripe-checkout-session.model.js';
import type { DeletionStripe } from '../../../../models/erasure/deletion-stripe.model.js';
import type { OpenCheckout } from '../../../../models/erasure/open-checkout.model.js';
import type { CheckoutSessionExpirer } from '../../../../ports/outbound/providers/checkout/checkout-session-expirer.port.js';
import type { CheckoutSessionFinder } from '../../../../ports/outbound/providers/checkout/checkout-session-finder.port.js';
import type { StripeCheckoutSessionReader } from '../../../../ports/outbound/providers/checkout/stripe-checkout-session-reader.port.js';
import type { SubscriptionCancellationProvider } from '../../../../ports/outbound/providers/subscriptions/subscription-cancellation-provider.port.js';
import type { OrganizationPaymentsErasure } from '../../../../ports/outbound/transactions/erasure/organization-payments-erasure.port.js';
import { CancelDeletedOrganizationSubscription } from './cancel-deleted-organization-subscription.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
/** Id of `organization.deleted.v1` of Atelier Nord. */
const erasureKey = '019b7a10-2b3c-7d4e-8f5a-6b7c8d9e0f23';
const key = `billing_deletion_${erasureKey}`;
const now = new Date('2027-01-01T10:00:10Z');
const binding = { customerId: 'cus_atelier_nord', subscriptionId: 'sub_atelier_nord' } as const;
const openCheckout: OpenCheckout = {
  providerKey: 'checkout_atelier_nord',
  sessionId: 'cs_test_atelier',
  target: null,
};
const completed: StripeCheckoutSession = {
  status: 'complete',
  sessionId: 'cs_test_atelier',
  providerKey: 'checkout_atelier_nord',
  liveMode: false,
  customerId: 'cus_atelier_checkout',
  subscriptionId: 'sub_atelier_checkout',
  priceId: 'price_team_month',
  quantity: 3,
};
const expired: StripeCheckoutSession = {
  status: 'expired',
  sessionId: 'cs_test_atelier',
  providerKey: 'checkout_atelier_nord',
  liveMode: false,
};

type State = Awaited<ReturnType<OrganizationPaymentsErasure['readDeletionState']>>;

function ready(
  bound: { readonly customerId: string; readonly subscriptionId: string } | null,
  open: readonly OpenCheckout[] = [],
): Extract<State, { readonly kind: 'ready' }> {
  return {
    kind: 'ready',
    binding: bound,
    openCheckouts: open,
    checkouts: open.map((checkout) => ({
      providerKey: checkout.providerKey,
      sessionId: checkout.sessionId,
    })),
  };
}

function stripe(options: {
  readonly sent?: Awaited<ReturnType<SubscriptionCancellationProvider['cancel']>>;
  readonly status?: string | Error;
  readonly sessions?: readonly StripeCheckoutSession[];
  readonly expire?: Awaited<ReturnType<CheckoutSessionExpirer['expire']>>;
  readonly found?: Awaited<ReturnType<CheckoutSessionFinder['find']>>;
}) {
  const sessions = [...(options.sessions ?? [])];
  const status = options.status ?? 'canceled';
  const provider = {
    cancel: vi.fn<SubscriptionCancellationProvider['cancel']>(() =>
      Promise.resolve(options.sent ?? 'applied'),
    ),
    readStatus: vi.fn<SubscriptionCancellationProvider['readStatus']>(() =>
      status instanceof Error ? Promise.reject(status) : Promise.resolve(status),
    ),
    find: vi.fn<CheckoutSessionFinder['find']>(() =>
      Promise.resolve(options.found ?? { status: 'unknown' }),
    ),
    read: vi.fn<StripeCheckoutSessionReader['retrieve']>(() =>
      Promise.resolve(
        sessions.length > 1 ? (sessions.shift() ?? expired) : (sessions[0] ?? expired),
      ),
    ),
    expire: vi.fn<CheckoutSessionExpirer['expire']>(() =>
      Promise.resolve(options.expire ?? 'applied'),
    ),
  };
  const ports: DeletionStripe = {
    subscriptions: { cancel: provider.cancel, readStatus: provider.readStatus },
    checkouts: { find: provider.find, read: provider.read, expire: provider.expire },
  };
  return { provider, ports };
}

function cancellation(
  state: State,
  ports: DeletionStripe | null,
  deleted = true,
): CancelDeletedOrganizationSubscription {
  return new CancelDeletedOrganizationSubscription(
    { readDeletionState: () => Promise.resolve(state) },
    ports,
    { isDeleted: () => Promise.resolve(deleted) },
    () => now,
  );
}

describe('CancelDeletedOrganizationSubscription', () => {
  it('cancels the bound subscription at once with a key of the deletion', async () => {
    const { provider, ports } = stripe({});
    await expect(
      cancellation(ready(binding), ports).execute({ organizationId: atelierNordId, erasureKey }),
    ).resolves.toEqual({ status: 'cancelled', customerId: 'cus_atelier_nord', checkouts: [] });
    expect(provider.cancel).toHaveBeenCalledExactlyOnceWith({
      subscriptionId: 'sub_atelier_nord',
      providerKey: `${key}:sub_atelier_nord`,
      deadline: new Date(now.getTime() + 180_000),
    });
  });

  it('expires an open Checkout session before declaring the organization without billing', async () => {
    const pending: StripeCheckoutSession = { status: 'pending' };
    const { provider, ports } = stripe({ sessions: [pending, expired] });
    await expect(
      cancellation(ready(null, [openCheckout]), ports).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toEqual({
      status: 'cancelled',
      customerId: null,
      checkouts: [{ providerKey: 'checkout_atelier_nord', sessionId: 'cs_test_atelier' }],
    });
    expect(provider.expire).toHaveBeenCalledExactlyOnceWith(
      'cs_test_atelier',
      `${key}:cs_test_atelier:expire`,
    );
    expect(provider.cancel).not.toHaveBeenCalled();
  });

  it('cancels the subscription of a Checkout that completed during the deletion', async () => {
    const pending: StripeCheckoutSession = { status: 'pending' };
    const { provider, ports } = stripe({ sessions: [pending, completed], expire: 'refused' });
    await expect(
      cancellation(ready(null, [openCheckout]), ports).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toEqual({
      status: 'cancelled',
      customerId: 'cus_atelier_checkout',
      checkouts: [{ providerKey: 'checkout_atelier_nord', sessionId: 'cs_test_atelier' }],
    });
    expect(provider.cancel).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        subscriptionId: 'sub_atelier_checkout',
        providerKey: `${key}:sub_atelier_checkout`,
      }),
    );
  });

  it('locates a session whose id was never committed and records it', async () => {
    const target = {
      organizationId: atelierNordId,
      providerKey: 'checkout_atelier_nord',
      providerStartedAt: new Date('2027-01-01T09:59:00Z'),
      sessionId: null,
      priceId: 'price_team_month',
      quantity: 3,
      expiresAt: Math.floor(now.getTime() / 1_000) + 3_600,
    };
    const { provider, ports } = stripe({
      found: { status: 'found', sessionId: 'cs_test_atelier' },
      sessions: [expired],
    });
    const result = await cancellation(
      ready(null, [{ providerKey: 'checkout_atelier_nord', sessionId: null, target }]),
      ports,
    ).execute({ organizationId: atelierNordId, erasureKey });
    expect(provider.find).toHaveBeenCalledExactlyOnceWith(target);
    expect(result).toEqual({
      status: 'cancelled',
      customerId: null,
      checkouts: [{ providerKey: 'checkout_atelier_nord', sessionId: 'cs_test_atelier' }],
    });
  });

  it('ends a reservation Stripe cannot find only once its session could no longer exist', async () => {
    const target = {
      organizationId: atelierNordId,
      providerKey: 'checkout_atelier_nord',
      providerStartedAt: new Date('2027-01-01T07:00:00Z'),
      sessionId: null,
      priceId: 'price_team_month',
      quantity: 3,
    };
    const state = (expiresAt: number) =>
      ready(null, [
        { providerKey: 'checkout_atelier_nord', sessionId: null, target: { ...target, expiresAt } },
      ]);
    const nowSeconds = Math.floor(now.getTime() / 1_000);
    const absent = { status: 'absent' } as const;
    await expect(
      cancellation(state(nowSeconds - 3_600), stripe({ found: absent }).ports).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toMatchObject({ status: 'cancelled' });
    // Within five minutes of the expiry, or before it, a session could still exist.
    for (const expiresAt of [nowSeconds - 240, nowSeconds + 60]) {
      await expect(
        cancellation(state(expiresAt), stripe({ found: absent }).ports).execute({
          organizationId: atelierNordId,
          erasureKey,
        }),
      ).resolves.toMatchObject({ status: 'deferred' });
    }
  });

  it('never treats a failed or inconclusive Checkout lookup as no session, however old', async () => {
    const target = {
      organizationId: atelierNordId,
      providerKey: 'checkout_atelier_nord',
      providerStartedAt: new Date('2026-12-01T07:00:00Z'),
      sessionId: null,
      priceId: 'price_team_month',
      quantity: 3,
      expiresAt: Math.floor(now.getTime() / 1_000) - 30 * 24 * 3_600,
    };
    const open = [{ providerKey: 'checkout_atelier_nord', sessionId: null, target }];
    const unknown = stripe({ found: { status: 'unknown' } });
    await expect(
      cancellation(ready(null, open), unknown.ports).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toEqual({
      status: 'deferred',
      customerId: null,
      checkouts: [{ providerKey: 'checkout_atelier_nord', sessionId: null }],
    });
    const failing = stripe({});
    failing.provider.find.mockRejectedValue(new Error('Stripe unavailable'));
    await expect(
      cancellation(ready(null, open), failing.ports).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toMatchObject({ status: 'deferred' });
    // A reservation of an earlier binary, without what locates its session, waits too.
    await expect(
      cancellation(
        ready(null, [{ providerKey: 'checkout_atelier_nord', sessionId: null, target: null }]),
        stripe({ found: { status: 'absent' } }).ports,
      ).execute({ organizationId: atelierNordId, erasureKey }),
    ).resolves.toMatchObject({ status: 'deferred' });
  });

  it('completes when Stripe refuses to cancel a subscription it already ended', async () => {
    await expect(
      cancellation(ready(binding), stripe({ sent: 'refused' }).ports).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toMatchObject({ status: 'cancelled', customerId: 'cus_atelier_nord' });
  });

  it('defers while an outcome is uncertain or a session or subscription still bills', async () => {
    const pending: StripeCheckoutSession = { status: 'pending' };
    for (const [state, ports] of [
      [ready(binding), stripe({ sent: 'uncertain' }).ports],
      [ready(binding), stripe({ status: 'active' }).ports],
      [ready(binding), stripe({ status: new Error('timeout') }).ports],
      [ready(binding, [openCheckout]), stripe({ expire: 'uncertain', sessions: [pending] }).ports],
      [ready(binding, [openCheckout]), stripe({ sessions: [pending, pending] }).ports],
    ] as const) {
      await expect(
        cancellation(state, ports).execute({ organizationId: atelierNordId, erasureKey }),
      ).resolves.toMatchObject({ status: 'deferred', customerId: 'cus_atelier_nord' });
    }
  });

  it('waits for an unresolved subscription mutation without calling Stripe', async () => {
    const { provider, ports } = stripe({});
    await expect(
      cancellation({ kind: 'reserved' }, ports).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toEqual({ status: 'deferred', customerId: null, checkouts: [] });
    expect(provider.cancel).not.toHaveBeenCalled();
  });

  it('has nothing to end without a binding or an open Checkout, even without a Stripe key', async () => {
    const resolved = { providerKey: 'checkout_atelier_old', sessionId: 'cs_test_old' };
    await expect(
      cancellation({ ...ready(null), checkouts: [resolved] }, null).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).resolves.toEqual({ status: 'unbound', customerId: null, checkouts: [resolved] });
    await expect(
      cancellation(ready(binding), null).execute({ organizationId: atelierNordId, erasureKey }),
    ).resolves.toMatchObject({ status: 'deferred' });
  });

  it('never cancels the subscription of an organization without a tombstone', async () => {
    const { provider, ports } = stripe({});
    await expect(
      cancellation(ready(binding), ports, false).execute({
        organizationId: atelierNordId,
        erasureKey,
      }),
    ).rejects.toThrow();
    expect(provider.cancel).not.toHaveBeenCalled();
  });
});

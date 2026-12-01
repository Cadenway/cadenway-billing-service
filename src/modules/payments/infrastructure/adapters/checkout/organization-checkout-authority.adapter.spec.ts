import type { InternalHttpClient } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import type { BillingEntitlement } from '../../../application/models/subscriptions/billing-entitlement.model.js';
import { createOrganizationCheckoutAuthority } from './organization-checkout-authority.adapter.js';

const organizationId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const providerKey = 'checkout_fixture';
const settings = {
  priceId: 'price_team_fixture',
  successUrl: 'https://app.example.test/billing?checkout=success',
  cancelUrl: 'https://app.example.test/billing?checkout=cancel',
};
const free: BillingEntitlement = {
  plan: 'free',
  seatLimit: 5,
  storageByteLimit: 2_000_000_000,
  version: 0,
};
const seatCount = { activeSeatCount: 5 };

function snapshot(body: unknown, cacheControl = 'private, no-store'): Response {
  return Response.json(body, { headers: { 'Cache-Control': cacheControl } });
}

function fixture(entitlement: BillingEntitlement = free) {
  const fetch = vi.fn<InternalHttpClient['fetch']>();
  const readEntitlement = vi.fn<(org: string) => Promise<BillingEntitlement>>();
  readEntitlement.mockResolvedValue(entitlement);
  return {
    fetch,
    readEntitlement,
    ...createOrganizationCheckoutAuthority({ fetch }, readEntitlement, {
      ...settings,
      freeSeatLimit: free.seatLimit,
    }),
  };
}

describe('Organization Checkout seat authority', () => {
  it('uses one signed seat count for the verified tenant', async () => {
    const authority = fixture();
    authority.fetch.mockResolvedValueOnce(snapshot(seatCount));

    await expect(authority.prepare(organizationId, providerKey, settings.priceId)).resolves.toEqual(
      {
        organizationId,
        providerKey,
        ...settings,
        quantity: 5,
      },
    );
    expect(authority.readEntitlement).toHaveBeenCalledExactlyOnceWith(organizationId);
    expect(authority.fetch).toHaveBeenCalledTimes(1);
    expect(authority.fetch.mock.calls[0]).toMatchObject([
      '/internal/v1/billing-active-seats',
      {
        claims: { actor: { type: 'system', id: 'billing-service' }, organizationId },
        cache: 'no-store',
        redirect: 'error',
      },
    ]);
  });

  it.each([1, 2, 3, 4, 6])(
    'uses the exact paid quantity for %s active billable seats',
    async (quantity) => {
      const authority = fixture();
      authority.fetch.mockResolvedValueOnce(snapshot({ activeSeatCount: quantity }));

      await expect(
        authority.prepare(organizationId, providerKey, settings.priceId),
      ).resolves.toEqual({
        organizationId,
        providerKey,
        ...settings,
        quantity,
      });
    },
  );

  it.each([
    { items: [], nextCursor: null },
    { activeSeatCount: '1' },
    { activeSeatCount: 1.5 },
    { activeSeatCount: -1 },
    { activeSeatCount: 0 },
    { activeSeatCount: 1, organizationId: 'other-tenant' },
  ])('fails closed on invalid or too-small seat evidence %j', async (invalid) => {
    const authority = fixture();
    authority.fetch.mockResolvedValueOnce(snapshot(invalid));
    await expect(
      authority.prepare(organizationId, providerKey, settings.priceId),
    ).resolves.toBeNull();
    expect(authority.fetch).toHaveBeenCalledTimes(1);
  });

  it('refuses Checkout if the effective Team allowance would reduce the existing seat limit', async () => {
    const authority = fixture({ ...free, seatLimit: 6 });
    authority.fetch.mockResolvedValueOnce(snapshot(seatCount));
    await expect(
      authority.prepare(organizationId, providerKey, settings.priceId),
    ).resolves.toBeNull();
  });

  it('admits a Free organization migrated to ten seats while the flag is off', async () => {
    const fetch = vi.fn<InternalHttpClient['fetch']>();
    fetch.mockResolvedValueOnce(snapshot(seatCount));
    const authority = createOrganizationCheckoutAuthority(
      { fetch },
      () =>
        Promise.resolve({ ...free, seatLimit: 10, storageByteLimit: 5_000_000_000, version: 1 }),
      { ...settings, freeSeatLimit: free.seatLimit, acceptedFreeSeats: [5, 10] },
    );
    await expect(
      authority.prepare(organizationId, providerKey, settings.priceId),
    ).resolves.toMatchObject({ quantity: 5 });
  });

  it.each([
    { ...free, plan: 'team' as const },
    { ...free, storageByteLimit: 100_000_000_001 },
  ])(
    'fails closed before reading Organization when committed limits prohibit Checkout',
    async (entitlement) => {
      const authority = fixture(entitlement);
      await expect(
        authority.prepare(organizationId, providerKey, settings.priceId),
      ).resolves.toBeNull();
      expect(authority.fetch).not.toHaveBeenCalled();
    },
  );

  it('fails closed when Organization is unreachable or serves cached evidence', async () => {
    const authority = fixture();
    authority.fetch.mockRejectedValueOnce(new Error('upstream details'));
    authority.fetch.mockResolvedValueOnce(snapshot(seatCount, 'public, max-age=60'));
    await expect(
      authority.prepare(organizationId, providerKey, settings.priceId),
    ).resolves.toBeNull();
    await expect(
      authority.prepare(organizationId, providerKey, settings.priceId),
    ).resolves.toBeNull();
  });

  it('rejects an oversized body even when Organization omits Content-Length', async () => {
    const authority = fixture();
    authority.fetch.mockResolvedValueOnce(
      new Response(new Uint8Array(4_097), {
        headers: { 'Cache-Control': 'private, no-store', 'Content-Type': 'application/json' },
      }),
    );
    await expect(
      authority.prepare(organizationId, providerKey, settings.priceId),
    ).resolves.toBeNull();
  });
});

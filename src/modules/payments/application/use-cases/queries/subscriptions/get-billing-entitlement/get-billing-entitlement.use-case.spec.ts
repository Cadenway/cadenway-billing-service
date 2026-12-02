import { describe, expect, it, vi } from 'vitest';

import { GetBillingEntitlement } from './get-billing-entitlement.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const legacy = { plan: 'free', seatLimit: 5, storageByteLimit: 2_000_000_000, version: 0 } as const;

describe('GetBillingEntitlement', () => {
  it('returns the legacy baseline only when no snapshot is committed', async () => {
    const team = {
      plan: 'team',
      seatLimit: 18,
      storageByteLimit: 100_000_000_000,
      version: 1,
    } as const;
    const tombstones = { isDeleted: () => Promise.resolve(false) };
    await expect(
      new GetBillingEntitlement(() => Promise.resolve(null), legacy, tombstones).execute({
        organizationId: atelierNordId,
      }),
    ).resolves.toEqual(legacy);
    await expect(
      new GetBillingEntitlement(() => Promise.resolve(team), legacy, tombstones).execute({
        organizationId: atelierNordId,
      }),
    ).resolves.toEqual(team);
  });

  it('refuses the entitlement of a deleted organization instead of the baseline its erased rows suggest', async () => {
    const readCommitted = vi.fn(() => Promise.resolve(null));
    await expect(
      new GetBillingEntitlement(readCommitted, legacy, {
        isDeleted: () => Promise.resolve(true),
      }).execute({ organizationId: atelierNordId }),
    ).rejects.toThrow();
    expect(readCommitted).not.toHaveBeenCalled();
  });
});

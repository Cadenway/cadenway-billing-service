import { describe, expect, it, vi } from 'vitest';

import { EraseDeletedOrganizations } from './erase-deleted-organizations.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const studioPivotId = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50';

describe('EraseDeletedOrganizations', () => {
  it('erases each due organization and postpones the deferred or failed ones', async () => {
    const postpone = vi.fn(() => Promise.resolve());
    const erase = vi.fn(({ organizationId }: { readonly organizationId: string }) =>
      organizationId === atelierNordId
        ? Promise.resolve('erased' as const)
        : Promise.reject(new Error('Stripe unavailable')),
    );
    const pass = new EraseDeletedOrganizations(
      {
        listPending: () =>
          Promise.resolve([
            { organizationId: atelierNordId, erasureKey: 'key-1', attempts: 0 },
            { organizationId: studioPivotId, erasureKey: 'key-2', attempts: 3 },
          ]),
        postpone,
      },
      { execute: erase },
    );

    await expect(pass.execute()).resolves.toEqual({ erased: 1, postponed: 1 });
    expect(erase).toHaveBeenCalledWith({ organizationId: studioPivotId, erasureKey: 'key-2' });
    expect(postpone).toHaveBeenCalledExactlyOnceWith(studioPivotId, 3);
  });
});

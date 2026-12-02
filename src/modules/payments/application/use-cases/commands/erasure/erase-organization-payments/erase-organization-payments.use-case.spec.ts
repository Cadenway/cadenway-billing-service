import { describe, expect, it, vi } from 'vitest';

import { EraseOrganizationPayments } from './erase-organization-payments.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

describe('EraseOrganizationPayments', () => {
  it('erases one batch of 500 rows per table and reports what remains', async () => {
    const eraseBatch = vi
      .fn<(organizationId: string, limit: number) => Promise<'more' | 'done' | 'reserved'>>()
      .mockResolvedValueOnce('more')
      .mockResolvedValueOnce('done')
      .mockResolvedValueOnce('reserved');
    const erase = new EraseOrganizationPayments(
      { eraseBatch },
      { isDeleted: () => Promise.resolve(true) },
    );
    await expect(erase.execute({ organizationId: atelierNordId })).resolves.toBe('more');
    await expect(erase.execute({ organizationId: atelierNordId })).resolves.toBe('done');
    await expect(erase.execute({ organizationId: atelierNordId })).resolves.toBe('deferred');
    expect(eraseBatch).toHaveBeenCalledWith(atelierNordId, 500);
  });

  it('never erases an organization without a tombstone', async () => {
    const eraseBatch = vi.fn(() => Promise.resolve('done' as const));
    await expect(
      new EraseOrganizationPayments(
        { eraseBatch },
        { isDeleted: () => Promise.resolve(false) },
      ).execute({ organizationId: atelierNordId }),
    ).rejects.toThrow();
    expect(eraseBatch).not.toHaveBeenCalled();
  });
});

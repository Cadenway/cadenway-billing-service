import { describe, expect, it, vi } from 'vitest';

import type { DeletedOrganizationPage } from '../../../../models/recovery/deleted-organization-page.model.js';
import { RecoverDeletedOrganizations } from './recover-deleted-organizations.use-case.js';

/** Atelier Nord, deleted on 1 January 2027. */
const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
/** Studio Pivot, deleted on 20 November 2026. */
const studioPivotId = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50';

function page(ids: readonly string[], nextCursor: string | null): DeletedOrganizationPage {
  return {
    items: ids.map((organizationId) => ({
      organizationId,
      deletedAt: new Date('2026-11-20T03:00:00Z'),
    })),
    nextCursor,
  };
}

describe('RecoverDeletedOrganizations', () => {
  it('records every tombstone of the export as a recovered deletion and stores each cursor', async () => {
    const readPage = vi
      .fn<(cursor: string | null, limit: number) => Promise<DeletedOrganizationPage>>()
      .mockResolvedValueOnce(page([studioPivotId], 'cursor-1'))
      .mockResolvedValueOnce(page([atelierNordId], null));
    const save = vi.fn<(cursor: string | null, complete: boolean) => Promise<void>>();
    const record = vi
      .fn<(input: { readonly eventId: string | null }) => Promise<'recorded' | 'known'>>()
      .mockResolvedValueOnce('recorded')
      .mockResolvedValueOnce('known');

    const recorded = await new RecoverDeletedOrganizations(
      { readPage },
      { read: () => Promise.resolve(null), save },
      { execute: record },
    ).execute();

    expect(recorded).toBe(1);
    expect(readPage.mock.calls).toEqual([
      [null, 100],
      ['cursor-1', 100],
    ]);
    expect(record).toHaveBeenNthCalledWith(1, {
      organizationId: studioPivotId,
      deletedAt: new Date('2026-11-20T03:00:00Z'),
      eventId: null,
    });
    // The end of the export keeps the cursor of its last page, read again by the next pass.
    expect(save.mock.calls).toEqual([
      ['cursor-1', false],
      ['cursor-1', true],
    ]);
  });

  it('resumes from the stored cursor', async () => {
    const readPage = vi
      .fn<(cursor: string | null, limit: number) => Promise<DeletedOrganizationPage>>()
      .mockResolvedValue(page([], null));
    await new RecoverDeletedOrganizations(
      { readPage },
      { read: () => Promise.resolve('cursor-7'), save: () => Promise.resolve() },
      { execute: () => Promise.resolve('known') },
    ).execute();
    expect(readPage).toHaveBeenCalledExactlyOnceWith('cursor-7', 100);
  });

  it('keeps the previous cursor when a tombstone of the page cannot be recorded', async () => {
    const save = vi.fn<(cursor: string | null, complete: boolean) => Promise<void>>();
    const recovery = new RecoverDeletedOrganizations(
      { readPage: () => Promise.resolve(page([atelierNordId], 'cursor-2')) },
      { read: () => Promise.resolve('cursor-1'), save },
      { execute: () => Promise.reject(new Error('database unavailable')) },
    );
    await expect(recovery.execute()).rejects.toThrow('database unavailable');
    expect(save).not.toHaveBeenCalled();
  });

  it('bounds one pass to twenty pages', async () => {
    let next = 0;
    const readPage = vi.fn(() => {
      next += 1;
      return Promise.resolve(page([], `cursor-${String(next)}`));
    });
    await new RecoverDeletedOrganizations(
      { readPage },
      { read: () => Promise.resolve(null), save: () => Promise.resolve() },
      { execute: () => Promise.resolve('known') },
    ).execute();
    expect(readPage).toHaveBeenCalledTimes(20);
  });
});

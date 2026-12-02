import { describe, expect, it, vi } from 'vitest';

import type { DeletedOrganizationPage } from '../../../../models/recovery/deleted-organization-page.model.js';
import type { DeletionRecoveryCursor } from '../../../../ports/outbound/persistence/recovery/deletion-recovery-cursor.port.js';
import { RecoverDeletedOrganizations } from './recover-deleted-organizations.use-case.js';

/** Atelier Nord, deleted on 1 January 2027. */
const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
/** Studio Pivot, deleted on 20 November 2026. */
const studioPivotId = '019a5f40-2b6d-7e1a-8c3f-5d7e9a1b3c50';
const now = new Date('2027-01-02T08:00:00Z');
/** A scan started an hour ago, still current. */
const currentScan = new Date('2027-01-02T07:00:00Z');

type Page = DeletedOrganizationPage | 'cursor-rejected';

function page(ids: readonly string[], nextCursor: string | null): DeletedOrganizationPage {
  return {
    items: ids.map((organizationId) => ({
      organizationId,
      deletedAt: new Date('2026-11-20T03:00:00Z'),
    })),
    nextCursor,
  };
}

function stored(cursor: string | null, scanStartedAt: Date | null) {
  const save = vi.fn<DeletionRecoveryCursor['save']>(() => Promise.resolve());
  return { read: () => Promise.resolve({ cursor, scanStartedAt }), save };
}

describe('RecoverDeletedOrganizations', () => {
  it('records every tombstone of the export as a recovered deletion and stores each cursor', async () => {
    const readPage = vi
      .fn<(cursor: string | null, limit: number) => Promise<Page>>()
      .mockResolvedValueOnce(page([studioPivotId], 'cursor-1'))
      .mockResolvedValueOnce(page([atelierNordId], null));
    const cursor = stored(null, currentScan);
    const record = vi
      .fn<(input: { readonly eventId: string | null }) => Promise<'recorded' | 'known'>>()
      .mockResolvedValueOnce('recorded')
      .mockResolvedValueOnce('known');

    const recorded = await new RecoverDeletedOrganizations(
      { readPage },
      cursor,
      { execute: record },
      () => now,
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
    expect(cursor.save.mock.calls).toEqual([
      ['cursor-1', { complete: false, scanStartedAt: currentScan }],
      ['cursor-1', { complete: true, scanStartedAt: currentScan }],
    ]);
  });

  it('resumes the current scan from the stored cursor', async () => {
    const readPage = vi
      .fn<(cursor: string | null, limit: number) => Promise<Page>>()
      .mockResolvedValue(page([], null));
    await new RecoverDeletedOrganizations(
      { readPage },
      stored('cursor-7', currentScan),
      { execute: () => Promise.resolve('known') },
      () => now,
    ).execute();
    expect(readPage).toHaveBeenCalledExactlyOnceWith('cursor-7', 100);
  });

  it('starts a full scan from the first page once a day, and on the first pass', async () => {
    for (const scanStartedAt of [new Date('2027-01-01T07:59:59Z'), null]) {
      const readPage = vi
        .fn<(cursor: string | null, limit: number) => Promise<Page>>()
        .mockResolvedValue(page([], null));
      const cursor = stored('cursor-7', scanStartedAt);
      await new RecoverDeletedOrganizations(
        { readPage },
        cursor,
        { execute: () => Promise.resolve('known') },
        () => now,
      ).execute();
      expect(readPage).toHaveBeenCalledExactlyOnceWith(null, 100);
      expect(cursor.save.mock.calls[0]).toEqual([null, { complete: false, scanStartedAt: now }]);
    }
  });

  it('starts the scan again from the first page when organization-service refuses the cursor', async () => {
    const readPage = vi
      .fn<(cursor: string | null, limit: number) => Promise<Page>>()
      .mockResolvedValueOnce('cursor-rejected')
      .mockResolvedValueOnce(page([studioPivotId], null));
    const cursor = stored('cursor-from-a-rotated-key', currentScan);
    const recorded = await new RecoverDeletedOrganizations(
      { readPage },
      cursor,
      { execute: () => Promise.resolve('recorded') },
      () => now,
    ).execute();
    expect(recorded).toBe(1);
    expect(readPage.mock.calls).toEqual([
      ['cursor-from-a-rotated-key', 100],
      [null, 100],
    ]);
    expect(cursor.save.mock.calls).toEqual([
      [null, { complete: false, scanStartedAt: now }],
      [null, { complete: true, scanStartedAt: now }],
    ]);
  });

  it('keeps the previous cursor when a tombstone of the page cannot be recorded', async () => {
    const cursor = stored('cursor-1', currentScan);
    const recovery = new RecoverDeletedOrganizations(
      { readPage: () => Promise.resolve(page([atelierNordId], 'cursor-2')) },
      cursor,
      { execute: () => Promise.reject(new Error('database unavailable')) },
      () => now,
    );
    await expect(recovery.execute()).rejects.toThrow('database unavailable');
    expect(cursor.save).not.toHaveBeenCalled();
  });

  it('bounds one pass to twenty pages', async () => {
    let next = 0;
    const readPage = vi.fn(() => {
      next += 1;
      return Promise.resolve(page([], `cursor-${String(next)}`));
    });
    await new RecoverDeletedOrganizations(
      { readPage },
      stored(null, currentScan),
      { execute: () => Promise.resolve('known') },
      () => now,
    ).execute();
    expect(readPage).toHaveBeenCalledTimes(20);
  });
});

import { describe, expect, it, vi } from 'vitest';

import { RecordOrganizationDeletion } from './record-organization-deletion.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const eventId = '019b7a10-2b3c-7d4e-8f5a-6b7c8d9e0f23';

describe('RecordOrganizationDeletion', () => {
  it('records the tombstone of the event whatever was applied before', async () => {
    const record = vi.fn(() => Promise.resolve('recorded' as const));
    await expect(
      new RecordOrganizationDeletion({ record }).execute({
        organizationId: atelierNordId,
        deletedAt: new Date('2027-01-01T10:00:05Z'),
        eventId,
      }),
    ).resolves.toBe('recorded');
    expect(record).toHaveBeenCalledExactlyOnceWith({
      organizationId: atelierNordId,
      deletedAt: new Date('2027-01-01T10:00:05Z'),
      eventId,
    });
  });

  it('refuses an invalid deletion time without recording', async () => {
    const record = vi.fn(() => Promise.resolve('recorded' as const));
    await expect(
      new RecordOrganizationDeletion({ record }).execute({
        organizationId: atelierNordId,
        deletedAt: new Date('not a date'),
        eventId: null,
      }),
    ).rejects.toThrow();
    expect(record).not.toHaveBeenCalled();
  });
});

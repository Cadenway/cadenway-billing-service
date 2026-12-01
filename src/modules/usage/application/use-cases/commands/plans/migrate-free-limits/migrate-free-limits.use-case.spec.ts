import { describe, expect, it, vi } from 'vitest';

import { MigrateFreeLimits } from './migrate-free-limits.use-case.js';

describe('MigrateFreeLimits', () => {
  it('reports each failing organization without stopping the batch, then moves on', async () => {
    const first = Array.from({ length: 50 }, (_, index) => `org-${String(index).padStart(2, '0')}`);
    const page = vi.fn((after: string | null) =>
      Promise.resolve(after === null ? first : ['org-50']),
    );
    const failure = new Error('Stripe cannot answer');
    const migrate = vi.fn((organizationId: string) => {
      if (organizationId === 'org-00') return Promise.reject(failure);
      if (organizationId === 'org-50') return Promise.resolve('migrated' as const);
      return Promise.resolve('unchanged' as const);
    });
    const migration = new MigrateFreeLimits({ page }, { migrate });

    await expect(migration.execute()).resolves.toEqual({
      migrated: 0,
      unchanged: 49,
      failed: [{ organizationId: 'org-00', error: failure }],
    });
    await expect(migration.execute()).resolves.toEqual({ migrated: 1, unchanged: 0, failed: [] });
    await migration.execute();

    expect(migrate).toHaveBeenCalledTimes(101);
    expect(page.mock.calls.map(([after]) => after)).toEqual([null, 'org-49', null]);
  });
});

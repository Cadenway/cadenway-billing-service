import { describe, expect, it, vi } from 'vitest';

import { MigrateFreeLimits } from './migrate-free-limits.use-case.js';

describe('MigrateFreeLimits', () => {
  it('walks the roster in batches past failing organizations, then starts over', async () => {
    const first = Array.from({ length: 50 }, (_, index) => `org-${String(index).padStart(2, '0')}`);
    const page = vi.fn((after: string | null) =>
      Promise.resolve(after === null ? first : ['org-50']),
    );
    const migrate = vi.fn((organizationId: string) =>
      organizationId === 'org-50'
        ? Promise.resolve('migrated' as const)
        : Promise.reject(new Error('down')),
    );
    const migration = new MigrateFreeLimits({ page }, { migrate });

    await expect(migration.execute()).resolves.toBe(0);
    await expect(migration.execute()).resolves.toBe(1);
    await migration.execute();

    expect(page.mock.calls.map(([after]) => after)).toEqual([null, 'org-49', null]);
  });
});

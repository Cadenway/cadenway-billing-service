import { describe, expect, it, vi } from 'vitest';

import { FreeLimitsMigrationWorker } from './free-limits-migration-worker.adapter.js';

describe('FreeLimitsMigrationWorker', () => {
  it('warns once per failed organization with its id and counts the failures', async () => {
    const warn = vi.fn();
    const worker = new FreeLimitsMigrationWorker(
      () =>
        Promise.resolve({
          migrated: 3,
          unchanged: 10,
          failed: [
            { organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f', error: new TypeError('x') },
            { organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b30', error: 'down' },
          ],
        }),
      { warn },
    );

    await worker.tick();
    await worker.onModuleDestroy();

    expect(worker.failures).toBe(2);
    expect(warn).toHaveBeenCalledWith(
      {
        component: 'free-limits-migration',
        organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
        errorType: 'TypeError',
      },
      'Free limits migration failed for an organization',
    );
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ failed: 2, failuresTotal: 2, migrated: 3 }),
      'Free limits migration pass had failures',
    );
    expect(warn).toHaveBeenCalledTimes(3);
  });
});

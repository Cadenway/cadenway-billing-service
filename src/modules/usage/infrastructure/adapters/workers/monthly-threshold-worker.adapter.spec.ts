import { describe, expect, it, vi } from 'vitest';

import { MonthlyThresholdWorker } from './monthly-threshold-worker.adapter.js';

describe('MonthlyThresholdWorker', () => {
  it('warns once per failed crossing with its organization id and error class only', async () => {
    const warn = vi.fn();
    const worker = new MonthlyThresholdWorker(
      () =>
        Promise.resolve({
          confirmed: 1,
          discarded: 0,
          failed: [
            {
              organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
              metric: 'api-calls',
              eventVersion: 2,
              error: new TypeError('x'),
            },
          ],
        }),
      { warn },
    );

    await worker.tick();
    await worker.onModuleDestroy();

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      {
        component: 'monthly-quota-threshold',
        organizationId: '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f',
        metric: 'api-calls',
        eventVersion: 2,
        errorType: 'TypeError',
      },
      'Monthly quota threshold confirmation failed for an organization',
    );
  });

  it('keeps running after a pass that could not list the pending crossings', async () => {
    const warn = vi.fn();
    const worker = new MonthlyThresholdWorker(() => Promise.reject(new Error('down')), { warn });

    await worker.tick();
    await worker.onModuleDestroy();

    expect(warn).toHaveBeenCalledExactlyOnceWith(
      { component: 'monthly-quota-threshold' },
      'Monthly quota threshold confirmation is pending',
    );
  });
});

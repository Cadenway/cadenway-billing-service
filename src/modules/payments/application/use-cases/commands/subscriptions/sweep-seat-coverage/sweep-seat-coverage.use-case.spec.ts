import { describe, expect, it, vi } from 'vitest';

import { SweepSeatCoverage } from './sweep-seat-coverage.use-case.js';

describe('SweepSeatCoverage', () => {
  it('moves past a full batch of failing renewals so later ones are covered', async () => {
    const failing = Array.from(
      { length: 20 },
      (_, index) => `org-${String(index).padStart(2, '0')}`,
    );
    const renewals = vi.fn((after: string | null) =>
      Promise.resolve(after === null ? failing : ['org-20']),
    );
    const cover = vi.fn((organizationId: string) =>
      organizationId === 'org-20' ? Promise.resolve('applied') : Promise.reject(new Error('down')),
    );
    const sweep = new SweepSeatCoverage({ renewals, page: () => Promise.resolve([]) }, cover);

    await sweep.execute();
    await sweep.execute();
    await sweep.execute();

    expect(renewals.mock.calls.map(([after]) => after)).toEqual([null, 'org-19', null]);
    expect(cover).toHaveBeenCalledWith('org-20');
  });
});

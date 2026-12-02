import { describe, expect, it, vi } from 'vitest';

import { MonthlyUsageError } from '../../../../../domain/errors/monthly/monthly-usage.error.js';

import { RecordMonthlyUsage } from './record-monthly-usage.use-case.js';

const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';

describe('RecordMonthlyUsage', () => {
  it('adds the units to the counter of the UTC month of the counted instant', async () => {
    const add = vi.fn(() => Promise.resolve());
    await new RecordMonthlyUsage({ add }).execute({
      organizationId: atelierNordId,
      metric: 'api-calls',
      countedAt: new Date('2026-12-31T23:59:30Z'),
      units: 7,
    });

    expect(add).toHaveBeenCalledWith(
      atelierNordId,
      'api-calls',
      new Date('2026-12-01T00:00:00Z'),
      7,
    );
  });

  it('refuses invalid units without writing', async () => {
    const add = vi.fn(() => Promise.resolve());
    await expect(
      new RecordMonthlyUsage({ add }).execute({
        organizationId: atelierNordId,
        metric: 'automation-runs',
        countedAt: new Date('2026-12-02T09:15:00Z'),
        units: 0,
      }),
    ).rejects.toBeInstanceOf(MonthlyUsageError);
    expect(add).not.toHaveBeenCalled();
  });
});

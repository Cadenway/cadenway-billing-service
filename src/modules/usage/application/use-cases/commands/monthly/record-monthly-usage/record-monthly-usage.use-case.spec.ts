import { describe, expect, it, vi } from 'vitest';

import { MonthlyUsageError } from '../../../../../domain/errors/monthly/monthly-usage.error.js';
import type { MonthlyUsageTransaction } from '../../../../ports/outbound/transactions/monthly/monthly-usage-transaction.port.js';

import { RecordMonthlyUsage } from './record-monthly-usage.use-case.js';

const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const start = new Date('2026-12-14T09:30:00Z');

function counters(measuredSince: Date | null): {
  readonly unitOfWork: {
    readonly run: <T>(
      organizationId: string,
      work: (transaction: MonthlyUsageTransaction) => Promise<T>,
    ) => Promise<T>;
  };
  readonly add: ReturnType<typeof vi.fn>;
  readonly run: ReturnType<typeof vi.fn>;
} {
  const add = vi.fn(() => Promise.resolve());
  const transaction: MonthlyUsageTransaction = {
    lockStart: () => Promise.resolve(measuredSince),
    add,
  };
  const run = vi.fn(
    (_organizationId: string, work: (tx: MonthlyUsageTransaction) => Promise<unknown>) =>
      work(transaction),
  );
  return {
    unitOfWork: { run: run as never },
    add,
    run,
  };
}

describe('RecordMonthlyUsage', () => {
  it('adds the units to the counter of the UTC month of the counted instant', async () => {
    const { unitOfWork, add, run } = counters(new Date('2026-12-01T00:00:00Z'));
    await new RecordMonthlyUsage(unitOfWork).execute({
      organizationId: atelierNordId,
      metric: 'api-calls',
      countedAt: new Date('2026-12-31T23:59:30Z'),
      units: 7,
    });

    expect(run).toHaveBeenCalledWith(atelierNordId, expect.any(Function));
    expect(add).toHaveBeenCalledWith(
      'api-calls',
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-01T00:00:00Z'),
      7,
    );
  });

  it('acknowledges an event before the start of the measurement without counting it', async () => {
    const { unitOfWork, add } = counters(start);
    await new RecordMonthlyUsage(unitOfWork).execute({
      organizationId: atelierNordId,
      metric: 'automation-runs',
      countedAt: new Date('2026-12-14T09:29:59.999Z'),
      units: 1,
    });

    expect(add).not.toHaveBeenCalled();
  });

  it('counts an event at the start of the measurement', async () => {
    const { unitOfWork, add } = counters(start);
    await new RecordMonthlyUsage(unitOfWork).execute({
      organizationId: atelierNordId,
      metric: 'automation-runs',
      countedAt: start,
      units: 1,
    });

    expect(add).toHaveBeenCalledWith('automation-runs', new Date('2026-12-01T00:00:00Z'), start, 1);
  });

  it('refuses an event while no start is recorded, so the kit redelivers it', async () => {
    const { unitOfWork, add } = counters(null);
    await expect(
      new RecordMonthlyUsage(unitOfWork).execute({
        organizationId: atelierNordId,
        metric: 'api-calls',
        countedAt: start,
        units: 3,
      }),
    ).rejects.toMatchObject({ reason: 'coverage-unknown' });
    expect(add).not.toHaveBeenCalled();
  });

  it('refuses invalid units without opening a transaction', async () => {
    const { unitOfWork, run } = counters(start);
    await expect(
      new RecordMonthlyUsage(unitOfWork).execute({
        organizationId: atelierNordId,
        metric: 'automation-runs',
        countedAt: start,
        units: 0,
      }),
    ).rejects.toBeInstanceOf(MonthlyUsageError);
    expect(run).not.toHaveBeenCalled();
  });
});

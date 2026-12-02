import { describe, expect, it, vi } from 'vitest';

import { MonthlyUsageError } from '../../../../../domain/errors/monthly/monthly-usage.error.js';
import type { MonthlyAllowances } from '../../../../models/monthly/monthly-allowances.model.js';
import type { MonthlyUsageTransaction } from '../../../../ports/outbound/transactions/monthly/monthly-usage-transaction.port.js';

import { RecordMonthlyUsage } from './record-monthly-usage.use-case.js';

const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const start = new Date('2026-12-14T09:30:00Z');

function counters(
  measuredSince: Date | null,
  usedBefore = 0,
): {
  readonly unitOfWork: {
    readonly run: <T>(
      organizationId: string,
      work: (transaction: MonthlyUsageTransaction) => Promise<T>,
    ) => Promise<T>;
  };
  readonly add: ReturnType<typeof vi.fn>;
  readonly recordThreshold: ReturnType<typeof vi.fn>;
  readonly run: ReturnType<typeof vi.fn>;
} {
  let used = usedBefore;
  const add = vi.fn((_metric: string, _period: Date, _generation: Date, units: number) => {
    used += units;
    return Promise.resolve(used);
  });
  const recordThreshold = vi.fn(() => Promise.resolve());
  const transaction: MonthlyUsageTransaction = {
    lockStart: () => Promise.resolve(measuredSince),
    add,
    recordThreshold,
  };
  const run = vi.fn(
    (_organizationId: string, work: (tx: MonthlyUsageTransaction) => Promise<unknown>) =>
      work(transaction),
  );
  return {
    unitOfWork: { run: run as never },
    add,
    recordThreshold,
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
  describe('with threshold v2', () => {
    const december = new Date('2026-12-01T00:00:00Z');
    const free: MonthlyAllowances = {
      apiCalls: { kind: 'limited', limit: 10_000 },
      automationRuns: { kind: 'unlimited' },
    };
    const allowances = (value: MonthlyAllowances) => ({
      read: vi.fn(() => Promise.resolve(value)),
    });

    it('keeps a pending crossing when the increment reaches 80 percent of a limited allowance', async () => {
      const { unitOfWork, recordThreshold } = counters(december, 7_990);
      const reader = allowances(free);
      await new RecordMonthlyUsage(unitOfWork, reader).execute({
        organizationId: atelierNordId,
        metric: 'api-calls',
        countedAt: new Date('2026-12-14T10:00:00Z'),
        units: 42,
      });

      expect(reader.read).toHaveBeenCalledWith(atelierNordId);
      expect(recordThreshold).toHaveBeenCalledExactlyOnceWith(
        {
          metric: 'api-calls',
          used: 8_032,
          limit: 10_000,
          thresholdPercent: 80,
          periodStart: december,
        },
        december,
      );
    });

    it('records no crossing below the threshold or once the month is already above it', async () => {
      const below = counters(december, 7_000);
      await new RecordMonthlyUsage(below.unitOfWork, allowances(free)).execute({
        organizationId: atelierNordId,
        metric: 'api-calls',
        countedAt: new Date('2026-12-14T10:00:00Z'),
        units: 999,
      });
      const above = counters(december, 8_000);
      await new RecordMonthlyUsage(above.unitOfWork, allowances(free)).execute({
        organizationId: atelierNordId,
        metric: 'api-calls',
        countedAt: new Date('2026-12-14T10:00:00Z'),
        units: 1,
      });

      expect(below.recordThreshold).not.toHaveBeenCalled();
      expect(above.recordThreshold).not.toHaveBeenCalled();
    });

    it('never crosses an unlimited or contract allowance', async () => {
      const unlimited = counters(december, 0);
      await new RecordMonthlyUsage(unlimited.unitOfWork, allowances(free)).execute({
        organizationId: atelierNordId,
        metric: 'automation-runs',
        countedAt: new Date('2026-12-14T10:00:00Z'),
        units: 1,
      });
      const contract = counters(december, 0);
      await new RecordMonthlyUsage(
        contract.unitOfWork,
        allowances({ apiCalls: { kind: 'contract' }, automationRuns: { kind: 'contract' } }),
      ).execute({
        organizationId: atelierNordId,
        metric: 'api-calls',
        countedAt: new Date('2026-12-14T10:00:00Z'),
        units: 9_000_000,
      });

      expect(unlimited.recordThreshold).not.toHaveBeenCalled();
      expect(contract.recordThreshold).not.toHaveBeenCalled();
    });

    it('measures a January event against January, which starts again from zero', async () => {
      const { unitOfWork, add, recordThreshold } = counters(december, 0);
      await new RecordMonthlyUsage(
        unitOfWork,
        allowances({ ...free, automationRuns: { kind: 'limited', limit: 1 } }),
      ).execute({
        organizationId: atelierNordId,
        metric: 'automation-runs',
        countedAt: new Date('2027-01-01T00:00:00Z'),
        units: 1,
      });

      const january = new Date('2027-01-01T00:00:00Z');
      expect(add).toHaveBeenCalledWith('automation-runs', january, december, 1);
      expect(recordThreshold).toHaveBeenCalledWith(
        expect.objectContaining({ periodStart: january, used: 1, limit: 1 }),
        december,
      );
    });

    it('reads no allowance while threshold v2 is disabled', async () => {
      const { unitOfWork, recordThreshold } = counters(december, 7_990);
      await new RecordMonthlyUsage(unitOfWork).execute({
        organizationId: atelierNordId,
        metric: 'api-calls',
        countedAt: new Date('2026-12-14T10:00:00Z'),
        units: 42,
      });

      expect(recordThreshold).not.toHaveBeenCalled();
    });

    it('records nothing for an event before the start of the measurement', async () => {
      const { unitOfWork, recordThreshold } = counters(start, 7_990);
      const reader = allowances(free);
      await new RecordMonthlyUsage(unitOfWork, reader).execute({
        organizationId: atelierNordId,
        metric: 'api-calls',
        countedAt: new Date('2026-12-14T09:00:00Z'),
        units: 42,
      });

      expect(reader.read).not.toHaveBeenCalled();
      expect(recordThreshold).not.toHaveBeenCalled();
    });
  });
});

describe('RecordMonthlyUsage of a deleted organization', () => {
  it('acknowledges the event without counting it', async () => {
    const { unitOfWork, add } = counters(start);
    await new RecordMonthlyUsage(unitOfWork, null, {
      isDeleted: () => Promise.resolve(true),
    }).execute({
      organizationId: atelierNordId,
      metric: 'automation-runs',
      countedAt: new Date('2026-12-20T08:00:00Z'),
      units: 1,
    });
    expect(add).not.toHaveBeenCalled();
  });
});

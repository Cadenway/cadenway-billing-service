import { describe, expect, it, vi } from 'vitest';

import type { MonthlyThresholdCrossing } from '../../../../models/monthly/monthly-threshold-crossing.model.js';
import type { PendingMonthlyThreshold } from '../../../../models/monthly/pending-monthly-threshold.model.js';
import type { MonthlyThresholdTransaction } from '../../../../ports/outbound/transactions/monthly/monthly-threshold-transaction.port.js';

import { ConfirmMonthlyThresholds } from './confirm-monthly-thresholds.use-case.js';

const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const december = new Date('2026-12-01T00:00:00Z');
const generationStart = new Date('2026-12-14T09:30:00Z');

function harness(
  pending: readonly PendingMonthlyThreshold[],
  crossing: MonthlyThresholdCrossing | null,
  used: number,
): {
  readonly confirm: ConfirmMonthlyThresholds;
  readonly transaction: {
    readonly lockPending: ReturnType<typeof vi.fn>;
    readonly counter: ReturnType<typeof vi.fn>;
    readonly publish: ReturnType<typeof vi.fn>;
    readonly settle: ReturnType<typeof vi.fn>;
    readonly postpone: ReturnType<typeof vi.fn>;
  };
  readonly run: ReturnType<typeof vi.fn>;
} {
  const transaction = {
    lockPending: vi.fn(() => Promise.resolve(crossing)),
    counter: vi.fn(() => Promise.resolve(used)),
    publish: vi.fn(() => Promise.resolve()),
    settle: vi.fn(() => Promise.resolve()),
    postpone: vi.fn(() => Promise.resolve()),
  };
  const run = vi.fn(
    (_organizationId: string, work: (tx: MonthlyThresholdTransaction) => Promise<unknown>) =>
      work(transaction),
  );
  const confirm = new ConfirmMonthlyThresholds(
    { list: () => Promise.resolve(pending) },
    { run: run as never },
  );
  return { confirm, transaction, run };
}

describe('ConfirmMonthlyThresholds', () => {
  it('publishes a crossing of December against December after the month rolled over', async () => {
    const { confirm, transaction, run } = harness(
      [{ organizationId: atelierNordId, metric: 'automation-runs', eventVersion: 3 }],
      { periodStart: december, generationStart, limit: 10_000 },
      8_042,
    );

    await expect(confirm.execute()).resolves.toEqual({ confirmed: 1, discarded: 0, failed: [] });

    expect(run).toHaveBeenCalledWith(atelierNordId, expect.any(Function));
    expect(transaction.lockPending).toHaveBeenCalledWith('automation-runs', 3);
    expect(transaction.counter).toHaveBeenCalledWith('automation-runs', december, generationStart);
    expect(transaction.publish).toHaveBeenCalledExactlyOnceWith(3, {
      metric: 'automation-runs',
      used: 8_042,
      limit: 10_000,
      thresholdPercent: 80,
      periodStart: december,
    });
    expect(transaction.settle).toHaveBeenCalledWith('automation-runs', 3, 'confirmed');
    expect(transaction.postpone).not.toHaveBeenCalled();
  });

  it('confirms each crossing of a month in its own transaction, in the listed order', async () => {
    const { confirm, transaction, run } = harness(
      [
        { organizationId: atelierNordId, metric: 'api-calls', eventVersion: 1 },
        { organizationId: atelierNordId, metric: 'api-calls', eventVersion: 2 },
      ],
      { periodStart: december, generationStart, limit: 10_000 },
      400_120,
    );

    await expect(confirm.execute()).resolves.toMatchObject({ confirmed: 2 });
    expect(run).toHaveBeenCalledTimes(2);
    expect(transaction.publish.mock.calls.map(([version]: readonly unknown[]) => version)).toEqual([
      1, 2,
    ]);
  });

  it('discards a crossing whose counter no longer reaches the recorded allowance', async () => {
    const { confirm, transaction } = harness(
      [{ organizationId: atelierNordId, metric: 'api-calls', eventVersion: 1 }],
      { periodStart: december, generationStart, limit: 10_000 },
      0,
    );

    await expect(confirm.execute()).resolves.toEqual({ confirmed: 0, discarded: 1, failed: [] });
    expect(transaction.publish).not.toHaveBeenCalled();
    expect(transaction.settle).toHaveBeenCalledWith('api-calls', 1, 'discarded');
  });

  it('skips a crossing another replica already settled', async () => {
    const { confirm, transaction } = harness(
      [{ organizationId: atelierNordId, metric: 'api-calls', eventVersion: 1 }],
      null,
      9_000,
    );

    await expect(confirm.execute()).resolves.toEqual({ confirmed: 0, discarded: 0, failed: [] });
    expect(transaction.publish).not.toHaveBeenCalled();
    expect(transaction.settle).not.toHaveBeenCalled();
  });

  it('postpones a failed crossing and keeps confirming the others', async () => {
    const otherId = '01938f6e-0000-7000-8000-000000000002';
    const { confirm, transaction } = harness(
      [
        { organizationId: atelierNordId, metric: 'api-calls', eventVersion: 1 },
        { organizationId: otherId, metric: 'api-calls', eventVersion: 1 },
      ],
      { periodStart: december, generationStart, limit: 10_000 },
      8_000,
    );
    const failure = new Error('outbox unavailable');
    transaction.publish.mockRejectedValueOnce(failure);

    await expect(confirm.execute()).resolves.toEqual({
      confirmed: 1,
      discarded: 0,
      failed: [
        { organizationId: atelierNordId, metric: 'api-calls', eventVersion: 1, error: failure },
      ],
    });
    expect(transaction.postpone).toHaveBeenCalledExactlyOnceWith('api-calls', 1);
  });

  it('reports a failure even when the crossing cannot be postponed', async () => {
    const { confirm, transaction } = harness(
      [{ organizationId: atelierNordId, metric: 'api-calls', eventVersion: 1 }],
      { periodStart: december, generationStart, limit: 10_000 },
      8_000,
    );
    const failure = new Error('database unavailable');
    transaction.lockPending.mockRejectedValueOnce(failure);
    transaction.postpone.mockRejectedValueOnce(new Error('still unavailable'));

    await expect(confirm.execute()).resolves.toEqual({
      confirmed: 0,
      discarded: 0,
      failed: [
        { organizationId: atelierNordId, metric: 'api-calls', eventVersion: 1, error: failure },
      ],
    });
  });
});

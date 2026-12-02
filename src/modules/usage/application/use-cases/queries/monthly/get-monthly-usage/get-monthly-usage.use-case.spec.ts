import { describe, expect, it, vi } from 'vitest';

import type { MonthlyAllowances } from '../../../../models/monthly/monthly-allowances.model.js';
import type { MonthlyCounter } from '../../../../models/monthly/monthly-counter.model.js';
import type { MonthlyMetering } from '../../../../models/monthly/monthly-metering.model.js';

import { GetMonthlyUsage } from './get-monthly-usage.use-case.js';

const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const measuredSince = new Date('2026-12-01T00:00:00Z');
const measuring: MonthlyMetering = { apiCalls: true, automationRuns: true };
const team: MonthlyAllowances = {
  apiCalls: { kind: 'limited', limit: 500_000 },
  automationRuns: { kind: 'limited', limit: 10_000 },
};

function counters(
  apiCalls: MonthlyCounter,
  automationRuns: MonthlyCounter,
): { readonly read: ReturnType<typeof vi.fn> } {
  return {
    read: vi.fn(() =>
      Promise.resolve({ 'api-calls': apiCalls, 'automation-runs': automationRuns }),
    ),
  };
}

function harness(
  options: {
    readonly apiCalls?: MonthlyCounter;
    readonly automationRuns?: MonthlyCounter;
    readonly metering?: MonthlyMetering;
    readonly identity?: (metric: string) => string | null;
    readonly now?: Date;
  } = {},
): {
  readonly usage: GetMonthlyUsage;
  readonly reader: { readonly read: ReturnType<typeof vi.fn> };
  readonly allowances: { readonly read: ReturnType<typeof vi.fn> };
  readonly syncStart: ReturnType<typeof vi.fn>;
} {
  const reader = counters(
    options.apiCalls ?? { used: 48_210, measuredSince },
    options.automationRuns ?? { used: 1_250, measuredSince },
  );
  const allowances = { read: vi.fn(() => Promise.resolve(team)) };
  const syncStart = vi.fn(() => Promise.resolve(measuredSince));
  const identity = options.identity ?? ((metric: string) => `2026-12-01T00:00:00Z/${metric}`);
  const usage = new GetMonthlyUsage(
    reader as never,
    allowances,
    { read: (metric) => Promise.resolve(identity(metric)) },
    { syncStart },
    options.metering ?? measuring,
    () => options.now ?? new Date('2026-12-31T23:59:59.999Z'),
  );
  return { usage, reader, allowances, syncStart };
}

describe('GetMonthlyUsage', () => {
  it('reads the counters of the current UTC month with the allowances of the current plan', async () => {
    const { usage, reader, allowances } = harness();

    await expect(usage.execute({ organizationId: atelierNordId })).resolves.toEqual({
      period: { start: measuredSince, end: new Date('2027-01-01T00:00:00Z') },
      apiCalls: { used: 48_210, allowance: team.apiCalls, measuredSince },
      automationRuns: { used: 1_250, allowance: team.automationRuns, measuredSince },
    });
    expect(reader.read).toHaveBeenCalledWith(atelierNordId, measuredSince);
    expect(allowances.read).toHaveBeenCalledWith(atelierNordId);
  });

  it('brings each start in step with its durable before reading the counters', async () => {
    const { usage, reader, syncStart } = harness();

    await usage.execute({ organizationId: atelierNordId });

    expect(syncStart.mock.calls).toEqual([
      ['api-calls', '2026-12-01T00:00:00Z/api-calls'],
      ['automation-runs', '2026-12-01T00:00:00Z/automation-runs'],
    ]);
    expect(syncStart.mock.invocationCallOrder[1]).toBeLessThan(
      reader.read.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it('starts a new month at midnight UTC on the first of January', async () => {
    const { usage, reader } = harness({ now: new Date('2027-01-01T00:00:00Z') });

    const result = await usage.execute({ organizationId: atelierNordId });

    expect(result?.period).toEqual({
      start: new Date('2027-01-01T00:00:00Z'),
      end: new Date('2027-02-01T00:00:00Z'),
    });
    expect(reader.read).toHaveBeenCalledWith(atelierNordId, new Date('2027-01-01T00:00:00Z'));
  });

  it.each([
    ['API call', { apiCalls: false, automationRuns: true }],
    ['automation run', { apiCalls: true, automationRuns: false }],
  ])(
    'is unavailable while %s metering is disabled, whatever was recorded before',
    async (_metric, metering: MonthlyMetering) => {
      const { usage, reader, allowances, syncStart } = harness({ metering });

      await expect(usage.execute({ organizationId: atelierNordId })).resolves.toBeNull();
      expect(syncStart).not.toHaveBeenCalled();
      expect(reader.read).not.toHaveBeenCalled();
      expect(allowances.read).not.toHaveBeenCalled();
    },
  );

  it('is unavailable while the broker cannot confirm a durable', async () => {
    const { usage, reader } = harness({
      identity: (metric) => (metric === 'automation-runs' ? null : 'identity'),
    });

    await expect(usage.execute({ organizationId: atelierNordId })).resolves.toBeNull();
    expect(reader.read).not.toHaveBeenCalled();
  });

  it('is unavailable while a metric has no recorded start', async () => {
    const { usage, allowances } = harness({ apiCalls: { used: 0, measuredSince: null } });

    await expect(usage.execute({ organizationId: atelierNordId })).resolves.toBeNull();
    expect(allowances.read).not.toHaveBeenCalled();
  });

  it('rejects when the current plan cannot be read', async () => {
    const { usage, allowances } = harness();
    allowances.read.mockRejectedValue(new Error('plan unavailable'));

    await expect(usage.execute({ organizationId: atelierNordId })).rejects.toThrow();
  });
});

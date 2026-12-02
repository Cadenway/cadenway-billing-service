import { describe, expect, it, vi } from 'vitest';

import type { MonthlyAllowances } from '../../../../models/monthly/monthly-allowances.model.js';
import type { MonthlyCounter } from '../../../../models/monthly/monthly-counter.model.js';

import { GetMonthlyUsage } from './get-monthly-usage.use-case.js';

const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const measuredSince = new Date('2026-12-01T00:00:00Z');
const measuring = { apiCalls: true, automationRuns: true } as const;
const team: MonthlyAllowances = {
  apiCalls: { kind: 'limited', limit: 500_000 },
  automationRuns: { kind: 'limited', limit: 10_000 },
};

function counters(
  apiCalls: MonthlyCounter,
  automationRuns: MonthlyCounter,
): { readonly read: () => Promise<Record<'api-calls' | 'automation-runs', MonthlyCounter>> } {
  return {
    read: vi.fn(() =>
      Promise.resolve({ 'api-calls': apiCalls, 'automation-runs': automationRuns }),
    ),
  };
}

describe('GetMonthlyUsage', () => {
  it('reads the counters of the current UTC month with the allowances of the current plan', async () => {
    const reader = counters({ used: 48_210, measuredSince }, { used: 1_250, measuredSince });
    const allowances = { read: vi.fn(() => Promise.resolve(team)) };
    const usage = new GetMonthlyUsage(
      reader,
      allowances,
      measuring,
      () => new Date('2026-12-31T23:59:59.999Z'),
    );

    await expect(usage.execute({ organizationId: atelierNordId })).resolves.toEqual({
      period: { start: measuredSince, end: new Date('2027-01-01T00:00:00Z') },
      apiCalls: { used: 48_210, allowance: team.apiCalls, measuredSince },
      automationRuns: { used: 1_250, allowance: team.automationRuns, measuredSince },
    });
    expect(reader.read).toHaveBeenCalledWith(atelierNordId, measuredSince);
    expect(allowances.read).toHaveBeenCalledWith(atelierNordId);
  });

  it('starts a new month at midnight UTC on the first of January', async () => {
    const reader = counters({ used: 0, measuredSince }, { used: 0, measuredSince });
    const usage = new GetMonthlyUsage(
      reader,
      { read: () => Promise.resolve(team) },
      measuring,
      () => new Date('2027-01-01T00:00:00Z'),
    );

    const result = await usage.execute({ organizationId: atelierNordId });

    expect(result?.period).toEqual({
      start: new Date('2027-01-01T00:00:00Z'),
      end: new Date('2027-02-01T00:00:00Z'),
    });
    expect(reader.read).toHaveBeenCalledWith(atelierNordId, new Date('2027-01-01T00:00:00Z'));
  });

  it.each([
    ['API calls', { used: 0, measuredSince: null }, { used: 0, measuredSince }],
    ['automation runs', { used: 0, measuredSince }, { used: 0, measuredSince: null }],
  ])(
    'is unavailable while %s have never been measured',
    async (_metric, apiCalls: MonthlyCounter, automationRuns: MonthlyCounter) => {
      const allowances = { read: vi.fn(() => Promise.resolve(team)) };
      const usage = new GetMonthlyUsage(
        counters(apiCalls, automationRuns),
        allowances,
        measuring,
        () => new Date('2026-12-02T09:15:00Z'),
      );

      await expect(usage.execute({ organizationId: atelierNordId })).resolves.toBeNull();
      expect(allowances.read).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['API call', { apiCalls: false, automationRuns: true }],
    ['automation run', { apiCalls: true, automationRuns: false }],
  ])(
    'is unavailable while %s metering is disabled, whatever was recorded before',
    async (_metric, metering: { readonly apiCalls: boolean; readonly automationRuns: boolean }) => {
      const reader = counters({ used: 5, measuredSince }, { used: 2, measuredSince });
      const allowances = { read: vi.fn(() => Promise.resolve(team)) };
      const usage = new GetMonthlyUsage(
        reader,
        allowances,
        metering,
        () => new Date('2026-12-02T09:15:00Z'),
      );

      await expect(usage.execute({ organizationId: atelierNordId })).resolves.toBeNull();
      expect(reader.read).not.toHaveBeenCalled();
      expect(allowances.read).not.toHaveBeenCalled();
    },
  );

  it('rejects when the current plan cannot be read', async () => {
    const usage = new GetMonthlyUsage(
      counters({ used: 0, measuredSince }, { used: 0, measuredSince }),
      { read: () => Promise.reject(new Error('plan unavailable')) },
      measuring,
      () => new Date('2026-12-02T09:15:00Z'),
    );

    await expect(usage.execute({ organizationId: atelierNordId })).rejects.toThrow();
  });
});

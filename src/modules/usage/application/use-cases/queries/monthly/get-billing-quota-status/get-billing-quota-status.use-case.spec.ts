import { describe, expect, it, vi } from 'vitest';

import type { MonthlyAllowance } from '../../../../models/monthly/monthly-allowance.model.js';
import type { GetMonthlyUsageOutput } from '../get-monthly-usage/get-monthly-usage.output.js';

import { GetBillingQuotaStatus } from './get-billing-quota-status.use-case.js';

const atelierNordId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const measuredSince = new Date('2026-12-01T00:00:00Z');
const period = { start: measuredSince, end: new Date('2027-01-01T00:00:00Z') };
const now = new Date('2026-12-28T18:00:00Z');

function usage(
  apiCalls: { readonly used: number; readonly allowance: MonthlyAllowance },
  automationRuns: { readonly used: number; readonly allowance: MonthlyAllowance },
): GetMonthlyUsageOutput {
  return {
    period,
    apiCalls: { ...apiCalls, measuredSince },
    automationRuns: { ...automationRuns, measuredSince },
  };
}

function status(result: GetMonthlyUsageOutput | null): {
  readonly query: GetBillingQuotaStatus;
  readonly execute: ReturnType<typeof vi.fn>;
} {
  const execute = vi.fn(() => Promise.resolve(result));
  return { query: new GetBillingQuotaStatus({ execute }, () => now), execute };
}

describe('GetBillingQuotaStatus', () => {
  it('reports both allowances within their limits for the verified organization', async () => {
    const { query, execute } = status(
      usage(
        { used: 48_210, allowance: { kind: 'limited', limit: 500_000 } },
        { used: 1_250, allowance: { kind: 'limited', limit: 10_000 } },
      ),
    );

    await expect(query.execute({ organizationId: atelierNordId })).resolves.toEqual({
      period,
      apiCalls: { exceeded: false },
      automationRuns: { exceeded: false },
    });
    expect(execute).toHaveBeenCalledWith({ organizationId: atelierNordId });
  });

  it('reports used-up Free API calls with the seconds until the end of the month', async () => {
    const { query } = status(
      usage(
        { used: 10_000, allowance: { kind: 'limited', limit: 10_000 } },
        { used: 4, allowance: { kind: 'unlimited' } },
      ),
    );

    await expect(query.execute({ organizationId: atelierNordId })).resolves.toEqual({
      period,
      apiCalls: { exceeded: true, retryAfterSeconds: 280_800 },
      automationRuns: { exceeded: false },
    });
  });

  it('reports used-up automation runs without a retry delay', async () => {
    const { query } = status(
      usage(
        { used: 9_999, allowance: { kind: 'limited', limit: 10_000 } },
        { used: 10_001, allowance: { kind: 'limited', limit: 10_000 } },
      ),
    );

    await expect(query.execute({ organizationId: atelierNordId })).resolves.toEqual({
      period,
      apiCalls: { exceeded: false },
      automationRuns: { exceeded: true },
    });
  });

  it('never reports an unlimited or contract allowance as exceeded', async () => {
    const { query } = status(
      usage(
        { used: 912_400, allowance: { kind: 'contract' } },
        { used: 18_320, allowance: { kind: 'unlimited' } },
      ),
    );

    await expect(query.execute({ organizationId: atelierNordId })).resolves.toMatchObject({
      apiCalls: { exceeded: false },
      automationRuns: { exceeded: false },
    });
  });

  it('is unavailable while the counters are unavailable', async () => {
    const { query } = status(null);

    await expect(query.execute({ organizationId: atelierNordId })).resolves.toBeNull();
  });
});

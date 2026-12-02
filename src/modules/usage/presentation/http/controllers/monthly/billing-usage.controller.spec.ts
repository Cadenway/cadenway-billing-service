import { runWithOrganizationContext } from '@cadenway/nest-common';
import { describe, expect, it, vi } from 'vitest';

import type { GetMonthlyUsage } from '../../../../application/use-cases/queries/monthly/get-monthly-usage/get-monthly-usage.use-case.js';

import { BillingUsageController } from './billing-usage.controller.js';

const organizationId = '01938f6e-6d1a-7c3e-9a51-2f0c4b8d7e10';
const context = {
  organizationId,
  actor: { type: 'user' as const, id: '01938f6e-8a42-7d5b-b2c9-5e1f3a6d9c24' },
  role: null,
  scopes: [],
};
const measuredSince = new Date('2026-12-14T09:30:00Z');
const usage = {
  period: { start: new Date('2026-12-01T00:00:00Z'), end: new Date('2027-01-01T00:00:00Z') },
  apiCalls: { used: 912_400, allowance: { kind: 'contract' }, measuredSince },
  automationRuns: { used: 18_320, allowance: { kind: 'contract' }, measuredSince },
} as const;

function controller(execute: GetMonthlyUsage['execute']): BillingUsageController {
  return new BillingUsageController({ execute } as unknown as GetMonthlyUsage);
}

describe('BillingUsageController', () => {
  it('answers the verified tenant with the contracted UTC date-times', async () => {
    const execute = vi.fn(() => Promise.resolve(usage));

    const result = await runWithOrganizationContext(context, () => controller(execute).get({}));

    expect(execute).toHaveBeenCalledWith({ organizationId });
    expect(result).toEqual({
      period: { start: '2026-12-01T00:00:00.000Z', end: '2027-01-01T00:00:00.000Z' },
      apiCalls: {
        used: 912_400,
        allowance: { kind: 'contract' },
        measuredSince: '2026-12-14T09:30:00.000Z',
      },
      automationRuns: {
        used: 18_320,
        allowance: { kind: 'contract' },
        measuredSince: '2026-12-14T09:30:00.000Z',
      },
    });
  });

  it.each([
    ['unmeasured counters', () => Promise.resolve(null)],
    [
      'an invalid counter',
      () => Promise.resolve({ ...usage, apiCalls: { ...usage.apiCalls, used: -1 } }),
    ],
    ['an unavailable plan', () => Promise.reject(new Error('private database details'))],
  ])('returns the same safe unavailable problem for %s', async (_reason, execute) => {
    await expect(
      runWithOrganizationContext(context, () =>
        controller(execute as GetMonthlyUsage['execute']).get({}),
      ),
    ).rejects.toMatchObject({ status: 503, response: { code: 'billing.unavailable' } });
  });

  it('cannot construct the tenant from input when no verified organization context exists', async () => {
    const execute = vi.fn();

    await expect(controller(execute).get({})).rejects.toThrow();
    expect(execute).not.toHaveBeenCalled();
  });
});

import { describe, expect, it } from 'vitest';

import { GetMonthlyAllowances } from './get-monthly-allowances.use-case.js';

describe('GetMonthlyAllowances', () => {
  const allowances = new GetMonthlyAllowances();

  it('limits Free API calls and leaves Free automation runs unlimited', () => {
    expect(allowances.execute({ plan: 'free' })).toEqual({
      apiCalls: { kind: 'limited', limit: 10_000 },
      automationRuns: { kind: 'unlimited' },
    });
  });

  it('publishes the Team catalog values', () => {
    expect(allowances.execute({ plan: 'team' })).toEqual({
      apiCalls: { kind: 'limited', limit: 500_000 },
      automationRuns: { kind: 'limited', limit: 10_000 },
    });
  });

  it('refers Enterprise allowances to the contract', () => {
    expect(allowances.execute({ plan: 'enterprise' })).toEqual({
      apiCalls: { kind: 'contract' },
      automationRuns: { kind: 'contract' },
    });
  });
});

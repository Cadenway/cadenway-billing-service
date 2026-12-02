import { describe, expect, it } from 'vitest';

import { monthlyAllowance } from './monthly-allowance.policy.js';

describe('monthlyAllowance', () => {
  it('limits a metric to the number the catalog publishes', () => {
    expect(monthlyAllowance('free', 10_000)).toEqual({ kind: 'limited', limit: 10_000 });
    expect(monthlyAllowance('team', 500_000)).toEqual({ kind: 'limited', limit: 500_000 });
  });

  it('leaves a metric unlimited where the Free catalog publishes no number', () => {
    expect(monthlyAllowance('free', null)).toEqual({ kind: 'unlimited' });
  });

  it('refers every Enterprise allowance to the contract', () => {
    expect(monthlyAllowance('enterprise', null)).toEqual({ kind: 'contract' });
    expect(monthlyAllowance('enterprise', 1)).toEqual({ kind: 'contract' });
  });
});

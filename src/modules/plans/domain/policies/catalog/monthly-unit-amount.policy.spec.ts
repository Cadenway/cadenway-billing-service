import { describe, expect, it } from 'vitest';

import { monthlyUnitAmount } from './monthly-unit-amount.policy.js';

describe('monthly unit amount', () => {
  it('keeps a monthly price as it is', () => {
    expect(monthlyUnitAmount('month', 600)).toBe(600);
  });

  it('divides the 60 EUR annual Team seat by twelve', () => {
    expect(monthlyUnitAmount('year', 6000)).toBe(500);
  });

  it('rounds half up to a whole minor unit', () => {
    expect(monthlyUnitAmount('year', 6006)).toBe(501);
    expect(monthlyUnitAmount('year', 6005)).toBe(500);
  });

  it('refuses a negative or fractional amount', () => {
    expect(() => monthlyUnitAmount('year', -1)).toThrow(RangeError);
    expect(() => monthlyUnitAmount('month', 1.5)).toThrow(RangeError);
  });
});

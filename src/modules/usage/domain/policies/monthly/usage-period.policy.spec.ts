import { describe, expect, it } from 'vitest';

import { MonthlyUsageError } from '../../errors/monthly/monthly-usage.error.js';

import { monthlyIncrement, usagePeriodOf } from './usage-period.policy.js';

describe('usagePeriodOf', () => {
  it('returns the UTC calendar month that contains the instant', () => {
    expect(usagePeriodOf(new Date('2026-12-02T09:14:00Z'))).toEqual({
      start: new Date('2026-12-01T00:00:00Z'),
      end: new Date('2027-01-01T00:00:00Z'),
    });
  });

  it('counts the last instant of December in December and midnight in January', () => {
    expect(usagePeriodOf(new Date('2026-12-31T23:59:59.999Z')).start).toEqual(
      new Date('2026-12-01T00:00:00Z'),
    );
    expect(usagePeriodOf(new Date('2027-01-01T00:00:00Z'))).toEqual({
      start: new Date('2027-01-01T00:00:00Z'),
      end: new Date('2027-02-01T00:00:00Z'),
    });
  });

  it('uses UTC rather than a local offset at a month boundary', () => {
    expect(usagePeriodOf(new Date('2026-11-30T23:30:00-01:00')).start).toEqual(
      new Date('2026-12-01T00:00:00Z'),
    );
    expect(usagePeriodOf(new Date('2026-12-01T00:30:00+01:00')).start).toEqual(
      new Date('2026-11-01T00:00:00Z'),
    );
  });

  it('ends February on the first of March, in leap and common years', () => {
    expect(usagePeriodOf(new Date('2028-02-29T12:00:00Z')).end).toEqual(
      new Date('2028-03-01T00:00:00Z'),
    );
    expect(usagePeriodOf(new Date('2027-02-28T12:00:00Z')).end).toEqual(
      new Date('2027-03-01T00:00:00Z'),
    );
  });

  it('refuses an invalid instant', () => {
    expect(() => usagePeriodOf(new Date('not a date'))).toThrow(MonthlyUsageError);
  });
});

describe('monthlyIncrement', () => {
  it('accepts a positive safe integer', () => {
    expect(monthlyIncrement(42)).toBe(42);
    expect(monthlyIncrement(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
  });

  it.each([0, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, Number.NaN])('refuses %s units', (units) => {
    expect(() => monthlyIncrement(units)).toThrow(MonthlyUsageError);
  });
});

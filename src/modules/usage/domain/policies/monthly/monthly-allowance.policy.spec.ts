import { describe, expect, it } from 'vitest';

import { MonthlyUsageError } from '../../errors/monthly/monthly-usage.error.js';

import {
  monthlyAllowanceExceeded,
  monthlyThresholdCrossedAt,
  monthlyThresholdHolds,
  secondsUntilPeriodEnd,
} from './monthly-allowance.policy.js';

const december = new Date('2026-12-01T00:00:00Z');

describe('monthlyAllowanceExceeded', () => {
  it('reports a Free API call allowance used up at exactly 100 percent', () => {
    expect(monthlyAllowanceExceeded(9_999, 10_000)).toBe(false);
    expect(monthlyAllowanceExceeded(10_000, 10_000)).toBe(true);
    expect(monthlyAllowanceExceeded(10_001, 10_000)).toBe(true);
  });

  it('refuses an invalid counter or limit', () => {
    expect(() => monthlyAllowanceExceeded(-1, 10_000)).toThrow(MonthlyUsageError);
    expect(() => monthlyAllowanceExceeded(1, 0)).toThrow(MonthlyUsageError);
  });
});

describe('monthlyThresholdCrossedAt', () => {
  it('records the crossing of 80 percent of the Team automation runs in its month', () => {
    expect(monthlyThresholdCrossedAt('automation-runs', december, 7_999, 8_000, 10_000)).toEqual({
      metric: 'automation-runs',
      used: 8_000,
      limit: 10_000,
      thresholdPercent: 80,
      periodStart: december,
    });
  });

  it('records a crossing that jumps from below the threshold to above the allowance', () => {
    expect(monthlyThresholdCrossedAt('api-calls', december, 100, 12_000, 10_000)).toMatchObject({
      used: 12_000,
    });
  });

  it('creates no crossing below the threshold or once the counter is already at it', () => {
    expect(monthlyThresholdCrossedAt('api-calls', december, 7_000, 7_999, 10_000)).toBeUndefined();
    expect(monthlyThresholdCrossedAt('api-calls', december, 8_000, 9_000, 10_000)).toBeUndefined();
  });

  it('crosses again after a plan change raises the allowance above the counter', () => {
    expect(monthlyThresholdCrossedAt('api-calls', december, 8_500, 9_000, 10_000)).toBeUndefined();
    expect(
      monthlyThresholdCrossedAt('api-calls', december, 399_000, 400_120, 500_000),
    ).toMatchObject({ used: 400_120, limit: 500_000 });
  });

  it('refuses a decreasing counter', () => {
    expect(() => monthlyThresholdCrossedAt('api-calls', december, 10, 9, 10_000)).toThrow(
      MonthlyUsageError,
    );
  });
});

describe('monthlyThresholdHolds', () => {
  it('confirms a crossing against the counter and the allowance recorded with it', () => {
    expect(monthlyThresholdHolds(8_000, 10_000)).toBe(true);
    expect(monthlyThresholdHolds(7_999, 10_000)).toBe(false);
  });
});

describe('secondsUntilPeriodEnd', () => {
  it('returns the whole seconds until the end of the month', () => {
    expect(
      secondsUntilPeriodEnd(new Date('2027-01-01T00:00:00Z'), new Date('2026-12-28T18:00:00Z')),
    ).toBe(280_800);
  });

  it('rounds a partial second up and never returns less than one second', () => {
    expect(
      secondsUntilPeriodEnd(new Date('2027-01-01T00:00:00Z'), new Date('2026-12-31T23:59:58.5Z')),
    ).toBe(2);
    expect(
      secondsUntilPeriodEnd(new Date('2027-01-01T00:00:00Z'), new Date('2027-01-01T00:00:01Z')),
    ).toBe(1);
  });

  it('caps the delay at 31 days', () => {
    expect(
      secondsUntilPeriodEnd(new Date('2027-02-01T00:00:00Z'), new Date('2026-12-01T00:00:00Z')),
    ).toBe(2_678_400);
  });
});

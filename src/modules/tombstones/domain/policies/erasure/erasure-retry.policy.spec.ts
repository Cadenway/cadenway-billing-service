import { describe, expect, it } from 'vitest';

import { erasureRetryDelayMs } from './erasure-retry.policy.js';

describe('erasureRetryDelayMs', () => {
  it('waits 30 seconds after the first deferred attempt, doubling up to one hour', () => {
    expect(erasureRetryDelayMs(1)).toBe(30_000);
    expect(erasureRetryDelayMs(2)).toBe(60_000);
    expect(erasureRetryDelayMs(7)).toBe(1_920_000);
    expect(erasureRetryDelayMs(8)).toBe(3_600_000);
    expect(erasureRetryDelayMs(1_000_000)).toBe(3_600_000);
  });

  it('treats an invalid count as the first attempt', () => {
    expect(erasureRetryDelayMs(0)).toBe(30_000);
    expect(erasureRetryDelayMs(Number.NaN)).toBe(30_000);
  });
});

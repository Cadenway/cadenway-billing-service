import { describe, expect, it } from 'vitest';

import { isMeasured } from './metering-coverage.policy.js';

describe('isMeasured', () => {
  const start = new Date('2026-12-14T09:30:00.000Z');

  it('counts an event at or after the start of the measurement', () => {
    expect(isMeasured(start, start)).toBe(true);
    expect(isMeasured(new Date('2026-12-14T09:30:00.001Z'), start)).toBe(true);
  });

  it('leaves out an event before the start, even within the same month', () => {
    expect(isMeasured(new Date('2026-12-14T09:29:59.999Z'), start)).toBe(false);
    expect(isMeasured(new Date('2026-12-01T00:00:00.000Z'), start)).toBe(false);
  });
});

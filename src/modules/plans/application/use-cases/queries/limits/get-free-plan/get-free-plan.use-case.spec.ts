import { describe, expect, it } from 'vitest';

import { GetFreePlan } from './get-free-plan.use-case.js';

describe('GetFreePlan', () => {
  it('commits the former five seats and 2 GB until the migration is enabled', () => {
    expect(new GetFreePlan().execute()).toEqual({
      id: 'free',
      seats: 5,
      storageBytes: 2_000_000_000,
      legacy: { seats: 5, storageBytes: 2_000_000_000 },
      accepted: [
        { seats: 5, storageBytes: 2_000_000_000 },
        { seats: 10, storageBytes: 5_000_000_000 },
      ],
    });
  });

  it('commits ten seats and 5 GB once enabled, keeping the version-zero baseline apart', () => {
    expect(new GetFreePlan(true).execute()).toEqual({
      id: 'free',
      seats: 10,
      storageBytes: 5_000_000_000,
      legacy: { seats: 5, storageBytes: 2_000_000_000 },
      accepted: [
        { seats: 5, storageBytes: 2_000_000_000 },
        { seats: 10, storageBytes: 5_000_000_000 },
      ],
    });
  });
});

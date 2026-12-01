import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createStripePlanPriceReader } from './stripe-plan-price-reader.adapter.js';

const sdk = vi.hoisted(() => ({
  configure: vi.fn<(options: unknown) => void>(),
  retrieve: vi.fn<(id: string) => Promise<unknown>>(),
}));

vi.mock('stripe', () => ({
  default: class {
    // #region Properties
    /** Exposes only the SDK operation used by this adapter. */
    public readonly prices = { retrieve: sdk.retrieve };
    // #endregion

    // #region Constructor
    /** Records transport policies without retaining the credential. */
    public constructor(_credential: string, options: unknown) {
      sdk.configure(options);
    }
    // #endregion
  },
}));

const yearly = {
  object: 'price',
  id: 'price_team_year',
  active: true,
  livemode: false,
  type: 'recurring',
  billing_scheme: 'per_unit',
  currency: 'eur',
  unit_amount: 6000,
  tax_behavior: 'exclusive',
  recurring: { interval: 'year', interval_count: 1, usage_type: 'licensed' },
};

describe('Stripe plan price reader', () => {
  let clock = 0;
  const reader = () =>
    createStripePlanPriceReader('fixture-credential-placeholder', false, () => clock);

  beforeEach(() => {
    clock = 0;
    sdk.configure.mockReset();
    sdk.retrieve.mockReset();
  });

  it('describes an active yearly seat price without its identifier', async () => {
    sdk.retrieve.mockResolvedValue(yearly);

    await expect(reader().read('price_team_year')).resolves.toEqual({
      interval: 'year',
      unitAmountMinorUnits: 6000,
      currency: 'EUR',
      taxBehavior: 'exclusive',
    });
    expect(sdk.configure).toHaveBeenCalledExactlyOnceWith({
      timeout: 5_000,
      maxNetworkRetries: 0,
      telemetry: false,
    });
  });

  it('does not offer an archived or tiered price', async () => {
    sdk.retrieve.mockResolvedValueOnce({ ...yearly, active: false });
    sdk.retrieve.mockResolvedValueOnce({ ...yearly, billing_scheme: 'tiered', unit_amount: null });

    await expect(reader().read('price_team_year')).resolves.toBeNull();
    await expect(reader().read('price_team_year')).resolves.toBeNull();
  });

  it('refuses a price from the other Stripe mode', async () => {
    sdk.retrieve.mockResolvedValue({ ...yearly, livemode: true });

    await expect(reader().read('price_team_year')).rejects.toThrow();
  });

  it('serves a recently read price while Stripe is unavailable, then gives up after an hour', async () => {
    const prices = reader();
    sdk.retrieve.mockResolvedValueOnce(yearly);
    await prices.read('price_team_year');

    clock = 4 * 60 * 1_000;
    await prices.read('price_team_year');
    expect(sdk.retrieve).toHaveBeenCalledTimes(1);

    sdk.retrieve.mockRejectedValue(new Error('timeout'));
    clock = 30 * 60 * 1_000;
    await expect(prices.read('price_team_year')).resolves.toMatchObject({ interval: 'year' });
    clock = 61 * 60 * 1_000;
    await expect(prices.read('price_team_year')).rejects.toThrow();
  });
});

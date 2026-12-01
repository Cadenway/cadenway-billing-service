import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createStripeBillingPortalProvider } from './stripe-billing-portal.adapter.js';

const sdk = vi.hoisted(() => ({ create: vi.fn<(...args: unknown[]) => Promise<unknown>>() }));

vi.mock('stripe', () => ({
  default: class {
    // #region Properties
    /** Exposes only the portal operation used by this adapter. */
    public readonly billingPortal = { sessions: { create: sdk.create } };
    // #endregion
  },
}));

const session = {
  object: 'billing_portal.session',
  livemode: false,
  url: 'https://billing.stripe.com/p/session/test_YWNjdF8xTm9yZA',
};

describe('Stripe Billing Portal provider', () => {
  const provider = () =>
    createStripeBillingPortalProvider('fixture-credential-placeholder', false, 'bpc_cadenway');

  beforeEach(() => {
    sdk.create.mockReset();
  });

  it('creates a session with the configured portal configuration and flow', async () => {
    sdk.create.mockResolvedValue(session);

    await expect(
      provider().open({
        customerId: 'cus_atelier_nord',
        returnUrl: 'https://app.cadenway.example/organization/billing',
        flow: 'payment-method-update',
      }),
    ).resolves.toBe(session.url);
    expect(sdk.create).toHaveBeenCalledWith(
      {
        customer: 'cus_atelier_nord',
        configuration: 'bpc_cadenway',
        return_url: 'https://app.cadenway.example/organization/billing',
        flow_data: { type: 'payment_method_update' },
      },
      { timeout: 5_000 },
    );
  });

  it('refuses a session from the other Stripe mode or a Stripe failure', async () => {
    sdk.create.mockResolvedValueOnce({ ...session, livemode: true });
    await expect(
      provider().open({ customerId: 'cus_a', returnUrl: 'https://a.example/', flow: 'overview' }),
    ).rejects.toThrow();
    sdk.create.mockRejectedValueOnce(new Error('network'));
    await expect(
      provider().open({ customerId: 'cus_a', returnUrl: 'https://a.example/', flow: 'overview' }),
    ).rejects.toThrow();
  });
});

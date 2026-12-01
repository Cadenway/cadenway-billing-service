import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createStripeSubscriptionDetailsProvider } from './stripe-subscription-details.adapter.js';

const sdk = vi.hoisted(() => ({
  retrieveSubscription: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  preview: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
  retrieveCustomer: vi.fn<(...args: unknown[]) => Promise<unknown>>(),
}));

vi.mock('stripe', () => {
  class StripeError extends Error {}
  return {
    default: class {
      // #region Properties
      /** Exposes the subscription read of this adapter. */
      public readonly subscriptions = { retrieve: sdk.retrieveSubscription };

      /** Exposes the invoice preview of this adapter. */
      public readonly invoices = { createPreview: sdk.preview };

      /** Exposes the customer read of this adapter. */
      public readonly customers = { retrieve: sdk.retrieveCustomer };

      /** Mirrors the SDK error classes. */
      public static readonly errors = { StripeError };
      // #endregion
    },
  };
});

const card = {
  object: 'payment_method',
  type: 'card',
  card: { brand: 'visa', last4: '4242', exp_month: 8, exp_year: 2028 },
};
const customer = {
  object: 'customer',
  livemode: false,
  name: 'Atelier Nord',
  email: 'compta@ateliernord.fr',
  address: null,
  invoice_settings: { default_payment_method: card },
  tax_ids: { data: [] },
};

describe('Stripe subscription details provider', () => {
  const provider = () =>
    createStripeSubscriptionDetailsProvider('fixture-credential-placeholder', false);

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('marks the payment method partial when the subscription cannot be read', async () => {
    sdk.retrieveSubscription.mockRejectedValue(new Error('timeout'));
    sdk.preview.mockRejectedValue(new Error('timeout'));
    sdk.retrieveCustomer.mockResolvedValue(customer);

    const parts = await provider().read({
      customerId: 'cus_atelier_nord',
      subscriptionId: 'sub_atelier_nord',
    });

    expect(parts.paymentMethod).toBeNull();
    expect(parts.partial).toEqual(
      expect.arrayContaining(['price', 'billingPeriod', 'paymentMethod']),
    );
    expect(parts.partial).not.toContain('billingContact');
    expect(parts.billingContact).toMatchObject({ name: 'Atelier Nord' });
  });

  it("uses the customer's default method for a customer without a subscription", async () => {
    sdk.retrieveCustomer.mockResolvedValue(customer);

    const parts = await provider().read({ customerId: 'cus_atelier_nord', subscriptionId: null });

    expect(parts.paymentMethod).toEqual({
      type: 'card',
      brand: 'visa',
      last4: '4242',
      expiryMonth: 8,
      expiryYear: 2028,
    });
    expect(parts.partial).toEqual([]);
  });
});

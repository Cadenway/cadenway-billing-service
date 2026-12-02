import { describe, expect, it, vi } from 'vitest';

import { RecordErasedStripeReferences } from './record-erased-stripe-references.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

describe('RecordErasedStripeReferences', () => {
  it('keeps the customer and the Checkouts of the deleted organization', async () => {
    const recordStripeReferences = vi.fn(() => Promise.resolve());
    const checkouts = [
      { providerKey: 'checkout_atelier_nord_1', sessionId: 'cs_test_atelier' },
      { providerKey: 'checkout_atelier_nord_2', sessionId: null },
    ];
    await new RecordErasedStripeReferences({ recordStripeReferences }).execute({
      organizationId: atelierNordId,
      customerId: 'cus_atelier_nord',
      checkouts,
    });
    expect(recordStripeReferences).toHaveBeenCalledExactlyOnceWith(atelierNordId, {
      customerId: 'cus_atelier_nord',
      checkouts,
    });
  });

  it('refuses anything that is not a Stripe identity of Billing', async () => {
    const recordStripeReferences = vi.fn(() => Promise.resolve());
    const use = new RecordErasedStripeReferences({ recordStripeReferences });
    await expect(
      use.execute({ organizationId: atelierNordId, customerId: 'sub_atelier', checkouts: [] }),
    ).rejects.toThrow();
    await expect(
      use.execute({
        organizationId: atelierNordId,
        customerId: null,
        checkouts: [{ providerKey: 'checkout_atelier', sessionId: 'sub_atelier' }],
      }),
    ).rejects.toThrow();
    expect(recordStripeReferences).not.toHaveBeenCalled();
  });
});

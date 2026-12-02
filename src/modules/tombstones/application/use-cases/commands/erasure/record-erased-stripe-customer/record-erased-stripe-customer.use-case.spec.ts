import { describe, expect, it, vi } from 'vitest';

import { RecordErasedStripeCustomer } from './record-erased-stripe-customer.use-case.js';

const atelierNordId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';

describe('RecordErasedStripeCustomer', () => {
  it('keeps only a Stripe customer identifier', async () => {
    const recordStripeCustomer = vi.fn(() => Promise.resolve());
    const use = new RecordErasedStripeCustomer({ recordStripeCustomer });
    await use.execute({ organizationId: atelierNordId, customerId: 'cus_atelier_nord' });
    await expect(
      use.execute({ organizationId: atelierNordId, customerId: 'sub_atelier_nord' }),
    ).rejects.toThrow();
    expect(recordStripeCustomer).toHaveBeenCalledExactlyOnceWith(atelierNordId, 'cus_atelier_nord');
  });
});

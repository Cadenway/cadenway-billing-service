import { describe, expect, it, vi } from 'vitest';

import type { BillingPortalProvider } from '../../../../ports/outbound/providers/portal/billing-portal-provider.port.js';
import { OpenBillingPortal } from './open-billing-portal.use-case.js';

const organizationId = '019a5f3c-8d2e-7c4a-9b1f-3e5d7a9c1b2f';
const web = { origin: 'https://app.cadenway.example', billingPath: '/organization/billing' };
const url = 'https://billing.stripe.com/p/session/test_YWNjdF8xTm9yZA';

function portal(): BillingPortalProvider {
  return { open: vi.fn().mockResolvedValue(url) };
}

describe('OpenBillingPortal', () => {
  const bound = {
    read: vi.fn().mockResolvedValue({
      revision: 1,
      binding: { customerId: 'cus_atelier_nord', subscriptionId: 'sub_atelier_nord' },
    }),
  };

  it('opens the payment method flow and returns to the localized Facturation page', async () => {
    const stripe = portal();
    await expect(
      new OpenBillingPortal(bound, stripe, web).execute({
        organizationId,
        flow: 'payment-method-update',
        returnPath: '/fr/organization/billing',
      }),
    ).resolves.toEqual({ status: 'ready', url });
    expect(stripe.open).toHaveBeenCalledWith({
      customerId: 'cus_atelier_nord',
      returnUrl: 'https://app.cadenway.example/fr/organization/billing',
      flow: 'payment-method-update',
    });
  });

  it('returns to the configured Facturation page without a return path', async () => {
    const stripe = portal();
    await new OpenBillingPortal(bound, stripe, web).execute({ organizationId, flow: 'overview' });
    expect(stripe.open).toHaveBeenCalledWith(
      expect.objectContaining({ returnUrl: 'https://app.cadenway.example/organization/billing' }),
    );
  });

  it('answers customer-missing for an organization that never paid', async () => {
    const stripe = portal();
    await expect(
      new OpenBillingPortal({ read: vi.fn().mockResolvedValue(null) }, stripe, web).execute({
        organizationId,
        flow: 'overview',
      }),
    ).resolves.toEqual({ status: 'customer-missing' });
    expect(stripe.open).not.toHaveBeenCalled();
  });
});

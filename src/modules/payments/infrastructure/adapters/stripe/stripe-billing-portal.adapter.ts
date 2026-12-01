import { remainingBudgetMs } from '@cadenway/nest-common';
import { assertNoActiveTransaction } from '@cadenway/nest-common/database';
import Stripe from 'stripe';
import { z } from 'zod';

import type { BillingPortalProvider } from '../../../application/ports/outbound/providers/portal/billing-portal-provider.port.js';

const maximumTimeoutMs = 5_000;
const portalSession = z.object({
  object: z.literal('billing_portal.session'),
  livemode: z.boolean(),
  url: z
    .string()
    .max(2_048)
    .refine((value) => URL.parse(value)?.protocol === 'https:'),
});

/**
 * Creates Billing Portal sessions with the configuration Billing set up for Cadenway: payment
 * method, billing details and invoice history, without cancellation, plan switching or quantity
 * changes. The configuration itself lives in the Stripe account.
 */
export function createStripeBillingPortalProvider(
  apiKey: string,
  liveMode: boolean,
  configurationId: string,
): BillingPortalProvider {
  const stripe = new Stripe(apiKey, {
    timeout: maximumTimeoutMs,
    maxNetworkRetries: 0,
    telemetry: false,
  });
  return {
    async open({ customerId, returnUrl, flow }) {
      assertNoActiveTransaction();
      const timeout = Math.min(maximumTimeoutMs, remainingBudgetMs() ?? maximumTimeoutMs);
      if (timeout <= 0) throw unavailable();
      let response: unknown;
      try {
        response = await stripe.billingPortal.sessions.create(
          {
            customer: customerId,
            configuration: configurationId,
            return_url: returnUrl,
            ...(flow === 'payment-method-update'
              ? { flow_data: { type: 'payment_method_update' as const } }
              : {}),
          },
          { timeout },
        );
      } catch {
        // Stripe errors can carry request headers and provider response data.
        throw unavailable();
      }
      const session = portalSession.safeParse(response);
      if (!session.success || session.data.livemode !== liveMode) throw unavailable();
      return session.data.url;
    },
  };
}

function unavailable(): Error {
  return new Error('The Stripe Billing Portal is unavailable.');
}

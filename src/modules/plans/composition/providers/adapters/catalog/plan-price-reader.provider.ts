import { CONFIG } from '@cadenway/nest-common';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import type { PlanPriceReader } from '../../../../application/ports/outbound/providers/catalog/plan-price-reader.port.js';
import { createStripePlanPriceReader } from '../../../../infrastructure/adapters/stripe/stripe-plan-price-reader.adapter.js';
import { PLAN_PRICE_READER } from '../../../tokens/catalog/plan-price-reader.token.js';

/** Shares one price cache between the catalog and Checkout; without a Stripe key nothing is read. */
export const planPriceReaderProvider: FactoryProvider<PlanPriceReader> = {
  provide: PLAN_PRICE_READER,
  inject: [CONFIG],
  useFactory: (config: AppConfig): PlanPriceReader => {
    const key = config.BILLING_STRIPE_API_KEY;
    if (key === undefined) {
      return {
        read: () => Promise.reject(new Error('No Stripe key is configured to read prices.')),
      };
    }
    return createStripePlanPriceReader(key, config.BILLING_STRIPE_WEBHOOK_MODE === 'live');
  },
};

import { CONFIG } from '@cadenway/nest-common';
import { TenantTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { OpenBillingPortal } from '../../../../application/use-cases/commands/portal/open-billing-portal/open-billing-portal.use-case.js';
import { createStripeBillingPortalProvider } from '../../../../infrastructure/adapters/stripe/stripe-billing-portal.adapter.js';
import { DrizzleStripeBindingReader } from '../../../../infrastructure/persistence/drizzle/repositories/subscriptions/drizzle-stripe-binding.repository.js';

/** Enables the Billing Portal once its Stripe configuration and the web origin are set. */
export const openBillingPortalProvider: FactoryProvider<OpenBillingPortal | null> = {
  provide: OpenBillingPortal,
  inject: [CONFIG, TenantTransactionRunner],
  useFactory: (
    config: AppConfig,
    tenant: TenantTransactionRunner<DatabaseSchema>,
  ): OpenBillingPortal | null => {
    const {
      BILLING_STRIPE_PORTAL_CONFIGURATION_ID: configurationId,
      BILLING_STRIPE_API_KEY: key,
      BILLING_WEB_ORIGIN: origin,
    } = config;
    if (configurationId === undefined) return null;
    if (key === undefined || origin === undefined) {
      throw new Error('Billing Portal configuration is incomplete.');
    }
    return new OpenBillingPortal(
      new DrizzleStripeBindingReader(tenant),
      createStripeBillingPortalProvider(
        key,
        config.BILLING_STRIPE_WEBHOOK_MODE === 'live',
        configurationId,
      ),
      { origin, billingPath: config.BILLING_WEB_BILLING_PATH },
    );
  },
};

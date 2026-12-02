import { CONFIG } from '@cadenway/nest-common';
import { TenantTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { CheckOrganizationDeleted } from '../../../../../tombstones/public/tombstones/check-organization-deleted.js';
import { CancelDeletedOrganizationSubscription } from '../../../../application/use-cases/commands/erasure/cancel-deleted-organization-subscription/cancel-deleted-organization-subscription.use-case.js';
import { EraseOrganizationPayments } from '../../../../application/use-cases/commands/erasure/erase-organization-payments/erase-organization-payments.use-case.js';
import type { DeletionStripe } from '../../../../application/models/erasure/deletion-stripe.model.js';
import {
  createStripeCheckoutProvider,
  createStripeCheckoutSessionExpirer,
  createStripeCheckoutSessionReader,
} from '../../../../infrastructure/adapters/stripe/stripe-checkout-provider.adapter.js';
import { createStripeSubscriptionCancellationProvider } from '../../../../infrastructure/adapters/stripe/stripe-subscription-mutation.adapter.js';
import { DrizzleOrganizationPaymentsErasure } from '../../../../infrastructure/persistence/drizzle/transactions/erasure/drizzle-organization-payments-erasure.transaction.js';

/** The Stripe operations of a deletion with the configured key and mode. */
function deletionStripe(key: string, liveMode: boolean): DeletionStripe {
  const checkout = createStripeCheckoutProvider(key, liveMode);
  const sessions = createStripeCheckoutSessionReader(key, liveMode);
  const expirer = createStripeCheckoutSessionExpirer(key);
  return {
    subscriptions: createStripeSubscriptionCancellationProvider(key, liveMode),
    checkouts: {
      locate: (target) => checkout.recover(target),
      read: (sessionId) => sessions.retrieve(sessionId),
      expire: (sessionId, idempotencyKey) => expirer.expire(sessionId, idempotencyKey),
    },
  };
}

/**
 * Binds the cancellation of a deleted organization's subscription to Stripe whenever a Stripe key
 * is configured; without one, a bound organization waits until it is.
 */
export const cancelDeletedOrganizationSubscriptionProvider: FactoryProvider<CancelDeletedOrganizationSubscription> =
  {
    provide: CancelDeletedOrganizationSubscription,
    inject: [CONFIG, TenantTransactionRunner, CheckOrganizationDeleted],
    useFactory: (
      config: AppConfig,
      tenant: TenantTransactionRunner<DatabaseSchema>,
      deleted: CheckOrganizationDeleted,
    ): CancelDeletedOrganizationSubscription => {
      const key = config.BILLING_STRIPE_API_KEY;
      return new CancelDeletedOrganizationSubscription(
        new DrizzleOrganizationPaymentsErasure(tenant),
        key === undefined
          ? null
          : deletionStripe(key, config.BILLING_STRIPE_WEBHOOK_MODE === 'live'),
        { isDeleted: (organizationId) => deleted.execute({ organizationId }) },
      );
    },
  };

/** Binds the batched erasure of the Payments rows of a deleted organization. */
export const eraseOrganizationPaymentsProvider: FactoryProvider<EraseOrganizationPayments> = {
  provide: EraseOrganizationPayments,
  inject: [TenantTransactionRunner, CheckOrganizationDeleted],
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    deleted: CheckOrganizationDeleted,
  ): EraseOrganizationPayments =>
    new EraseOrganizationPayments(new DrizzleOrganizationPaymentsErasure(tenant), {
      isDeleted: (organizationId) => deleted.execute({ organizationId }),
    }),
};

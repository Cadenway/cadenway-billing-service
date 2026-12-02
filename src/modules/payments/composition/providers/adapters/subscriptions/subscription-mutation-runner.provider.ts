import { CONFIG, InternalHttpClient, InternalTokenSigner } from '@cadenway/nest-common';
import {
  SystemTransactionRunner,
  TenantTransactionRunner,
  type DatabaseSchema,
} from '@cadenway/nest-common/database';
import { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetFreePlan } from '../../../../../plans/public/limits/get-free-plan.js';
import { CheckOrganizationDeleted } from '../../../../../tombstones/public/tombstones/check-organization-deleted.js';
import type { ActiveSeatReader } from '../../../../application/ports/outbound/providers/subscriptions/active-seat-reader.port.js';
import type { SubscriptionMutationUnitOfWork } from '../../../../application/ports/outbound/transactions/subscriptions/subscription-mutation-unit-of-work.port.js';
import { SubscriptionMutationRunner } from '../../../../application/services/subscriptions/subscription-mutation-runner.service.js';
import type { SubscriptionRecordBackfill } from '../../../../application/services/subscriptions/subscription-record-backfill.service.js';
import { createOrganizationActiveSeatReader } from '../../../../infrastructure/adapters/organization/organization-active-seat-reader.adapter.js';
import { createStripeSubscriptionMutationProvider } from '../../../../infrastructure/adapters/stripe/stripe-subscription-mutation.adapter.js';
import { StripeEntitlementOutbox } from '../../../../infrastructure/messaging/outbox/subscriptions/stripe-entitlement-outbox.adapter.js';
import { SubscriptionRecordOutbox } from '../../../../infrastructure/messaging/outbox/subscriptions/subscription-record-outbox.adapter.js';
import { DrizzleSubscriptionMutationUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/subscriptions/drizzle-subscription-mutation.unit-of-work.js';
import { StripeEntitlementOutboxFence } from '../../../../infrastructure/persistence/drizzle/transactions/subscriptions/stripe-entitlement-outbox-fence.transaction.js';
import { ACTIVE_SEAT_READER } from '../../../tokens/subscriptions/active-seat-reader.token.js';
import { SUBSCRIPTION_MUTATION_RUNNER } from '../../../tokens/subscriptions/subscription-mutation-runner.token.js';
import { SUBSCRIPTION_MUTATION_STORE } from '../../../tokens/subscriptions/subscription-mutation-store.token.js';
import { SUBSCRIPTION_RECORD_BACKFILL } from '../../../tokens/subscriptions/subscription-record-backfill.token.js';

/** Binds the reservations of subscription mutations whenever Stripe settlement is enabled. */
export const subscriptionMutationStoreProvider: FactoryProvider<SubscriptionMutationUnitOfWork | null> =
  {
    provide: SUBSCRIPTION_MUTATION_STORE,
    inject: [
      CONFIG,
      TenantTransactionRunner,
      SystemTransactionRunner,
      GetFreePlan,
      OutboxWriter,
      CheckOrganizationDeleted,
    ],
    useFactory: (
      config: AppConfig,
      tenant: TenantTransactionRunner<DatabaseSchema>,
      system: SystemTransactionRunner<DatabaseSchema>,
      plans: GetFreePlan,
      writer: OutboxWriter,
      deleted: CheckOrganizationDeleted,
    ): SubscriptionMutationUnitOfWork | null => {
      if (!config.BILLING_STRIPE_SETTLEMENT_ENABLED) return null;
      const free = plans.execute();
      const decreases = config.BILLING_SEAT_DECREASE_ENABLED;
      return new DrizzleSubscriptionMutationUnitOfWork(
        tenant,
        system,
        {
          plan: 'free',
          seatLimit: free.legacy.seats,
          storageByteLimit: free.legacy.storageBytes,
          version: 0,
        },
        decreases ? 1 : free.seats,
        new StripeEntitlementOutboxFence(
          { seatLimit: free.seats, storageByteLimit: free.storageBytes },
          new StripeEntitlementOutbox(writer),
          config.BILLING_STRIPE_FREE_RETURN_ENABLED,
          decreases,
        ),
        new SubscriptionRecordOutbox(writer),
        decreases ? undefined : Math.max(...free.accepted.map((allowance) => allowance.seats)),
        { isDeleted: (organizationId) => deleted.execute({ organizationId }) },
      );
    },
  };

/** Binds the mutation protocol to the reservations and Stripe. */
export const subscriptionMutationRunnerProvider: FactoryProvider<SubscriptionMutationRunner | null> =
  {
    provide: SUBSCRIPTION_MUTATION_RUNNER,
    inject: [CONFIG, SUBSCRIPTION_MUTATION_STORE, SUBSCRIPTION_RECORD_BACKFILL],
    useFactory: (
      config: AppConfig,
      store: SubscriptionMutationUnitOfWork | null,
      backfill: SubscriptionRecordBackfill | null,
    ): SubscriptionMutationRunner | null => {
      const key = config.BILLING_STRIPE_API_KEY;
      if (store === null) return null;
      if (key === undefined) throw new Error('Stripe settlement configuration is incomplete.');
      return new SubscriptionMutationRunner(
        store,
        createStripeSubscriptionMutationProvider(
          key,
          config.BILLING_STRIPE_WEBHOOK_MODE === 'live',
        ),
        undefined,
        backfill ?? undefined,
      );
    },
  };

/** Binds Organization's signed active seat count when its origin and Billing's key are set. */
export const activeSeatReaderProvider: FactoryProvider<ActiveSeatReader | null> = {
  provide: ACTIVE_SEAT_READER,
  inject: [CONFIG],
  useFactory: async (config: AppConfig): Promise<ActiveSeatReader | null> => {
    const { ORGANIZATION_SERVICE_URL: baseUrl, INTERNAL_TOKEN_PRIVATE_JWK: privateJwk } = config;
    if (baseUrl === undefined || privateJwk === undefined) return null;
    const signer = await InternalTokenSigner.create({ issuer: 'billing-service', privateJwk });
    return createOrganizationActiveSeatReader(
      new InternalHttpClient({ service: 'organization-service', baseUrl, signer }),
    );
  },
};

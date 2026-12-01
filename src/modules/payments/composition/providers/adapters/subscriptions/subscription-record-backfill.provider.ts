import { CONFIG } from '@cadenway/nest-common';
import {
  SystemTransactionRunner,
  TenantTransactionRunner,
  type DatabaseSchema,
} from '@cadenway/nest-common/database';
import { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetFreePlan } from '../../../../../plans/public/limits/get-free-plan.js';
import { SubscriptionRecordBackfill } from '../../../../application/services/subscriptions/subscription-record-backfill.service.js';
import { createStripeSubscriptionProvider } from '../../../../infrastructure/adapters/stripe/stripe-subscription-provider.adapter.js';
import { SubscriptionRecordOutbox } from '../../../../infrastructure/messaging/outbox/subscriptions/subscription-record-outbox.adapter.js';
import { DrizzleStripeBindingReader } from '../../../../infrastructure/persistence/drizzle/repositories/subscriptions/drizzle-stripe-binding.repository.js';
import { DrizzleSubscriptionRecordBackfill } from '../../../../infrastructure/persistence/drizzle/transactions/subscriptions/drizzle-subscription-record-backfill.transaction.js';
import { SUBSCRIPTION_RECORD_BACKFILL } from '../../../tokens/subscriptions/subscription-record-backfill.token.js';

/** Binds the record backfill whenever Stripe settlement and its key are configured. */
export const subscriptionRecordBackfillProvider: FactoryProvider<SubscriptionRecordBackfill | null> =
  {
    provide: SUBSCRIPTION_RECORD_BACKFILL,
    inject: [CONFIG, TenantTransactionRunner, SystemTransactionRunner, GetFreePlan, OutboxWriter],
    useFactory: (
      config: AppConfig,
      tenant: TenantTransactionRunner<DatabaseSchema>,
      system: SystemTransactionRunner<DatabaseSchema>,
      plans: GetFreePlan,
      writer: OutboxWriter,
    ): SubscriptionRecordBackfill | null => {
      const key = config.BILLING_STRIPE_API_KEY;
      if (!config.BILLING_STRIPE_SETTLEMENT_ENABLED || key === undefined) return null;
      const free = plans.execute();
      return new SubscriptionRecordBackfill(
        new DrizzleStripeBindingReader(tenant),
        createStripeSubscriptionProvider(key, config.BILLING_STRIPE_WEBHOOK_MODE === 'live'),
        new DrizzleSubscriptionRecordBackfill(
          tenant,
          system,
          {
            plan: 'free',
            seatLimit: free.legacy.seats,
            storageByteLimit: free.legacy.storageBytes,
            version: 0,
          },
          new SubscriptionRecordOutbox(writer),
        ),
      );
    },
  };

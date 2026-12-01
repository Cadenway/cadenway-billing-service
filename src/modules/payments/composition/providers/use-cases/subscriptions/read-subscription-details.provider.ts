import { CONFIG } from '@cadenway/nest-common';
import { TenantTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetFreePlan } from '../../../../../plans/public/limits/get-free-plan.js';
import type { SubscriptionRecordBackfill } from '../../../../application/services/subscriptions/subscription-record-backfill.service.js';
import { SUBSCRIPTION_RECORD_BACKFILL } from '../../../tokens/subscriptions/subscription-record-backfill.token.js';
import { GetSubscriptionSummary } from '../../../../application/use-cases/queries/subscriptions/get-subscription-summary/get-subscription-summary.use-case.js';
import { ReadSubscriptionDetails } from '../../../../application/use-cases/queries/subscriptions/read-subscription-details/read-subscription-details.use-case.js';
import { createStripeSubscriptionDetailsProvider } from '../../../../infrastructure/adapters/stripe/stripe-subscription-details.adapter.js';
import { DrizzleSubscriptionRecordReader } from '../../../../infrastructure/persistence/drizzle/repositories/subscriptions/drizzle-subscription-record.repository.js';

/** Binds the committed plan and billed seats, read without Stripe. */
export const getSubscriptionSummaryProvider: FactoryProvider<GetSubscriptionSummary> = {
  provide: GetSubscriptionSummary,
  inject: [TenantTransactionRunner, GetFreePlan],
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    plans: GetFreePlan,
  ): GetSubscriptionSummary => {
    const free = plans.execute();
    return new GetSubscriptionSummary(
      new DrizzleSubscriptionRecordReader(tenant, {
        plan: 'free',
        seatLimit: free.legacy.seats,
        storageByteLimit: free.legacy.storageBytes,
        version: 0,
      }),
    );
  },
};

/** Binds the committed record and, with a Stripe key, the live Stripe parts. */
export const readSubscriptionDetailsProvider: FactoryProvider<ReadSubscriptionDetails> = {
  provide: ReadSubscriptionDetails,
  inject: [CONFIG, TenantTransactionRunner, GetFreePlan, SUBSCRIPTION_RECORD_BACKFILL],
  useFactory: (
    config: AppConfig,
    tenant: TenantTransactionRunner<DatabaseSchema>,
    plans: GetFreePlan,
    backfill: SubscriptionRecordBackfill | null,
  ): ReadSubscriptionDetails => {
    const free = plans.execute();
    const key = config.BILLING_STRIPE_API_KEY;
    return new ReadSubscriptionDetails(
      new DrizzleSubscriptionRecordReader(tenant, {
        plan: 'free',
        seatLimit: free.legacy.seats,
        storageByteLimit: free.legacy.storageBytes,
        version: 0,
      }),
      key === undefined
        ? null
        : createStripeSubscriptionDetailsProvider(
            key,
            config.BILLING_STRIPE_WEBHOOK_MODE === 'live',
          ),
      backfill ?? undefined,
    );
  },
};

import { CONFIG } from '@cadenway/nest-common';
import { TenantTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetFreePlan } from '../../../../../plans/public/limits/get-free-plan.js';
import { MigrateFreeEntitlement } from '../../../../application/use-cases/commands/subscriptions/migrate-free-entitlement/migrate-free-entitlement.use-case.js';
import { StripeEntitlementOutbox } from '../../../../infrastructure/messaging/outbox/subscriptions/stripe-entitlement-outbox.adapter.js';
import { SubscriptionRecordOutbox } from '../../../../infrastructure/messaging/outbox/subscriptions/subscription-record-outbox.adapter.js';
import { DrizzleFreeEntitlementMigration } from '../../../../infrastructure/persistence/drizzle/transactions/subscriptions/drizzle-free-entitlement-migration.transaction.js';

/** Enables the Free limits migration once `BILLING_NEW_FREE_LIMITS_ENABLED` is set. */
export const migrateFreeEntitlementProvider: FactoryProvider<MigrateFreeEntitlement | null> = {
  provide: MigrateFreeEntitlement,
  inject: [CONFIG, TenantTransactionRunner, GetFreePlan, OutboxWriter],
  useFactory: (
    config: AppConfig,
    tenant: TenantTransactionRunner<DatabaseSchema>,
    plans: GetFreePlan,
    writer: OutboxWriter,
  ): MigrateFreeEntitlement | null => {
    if (!config.BILLING_NEW_FREE_LIMITS_ENABLED) return null;
    const free = plans.execute();
    return new MigrateFreeEntitlement(
      new DrizzleFreeEntitlementMigration(
        tenant,
        {
          plan: 'free',
          seatLimit: free.legacy.seats,
          storageByteLimit: free.legacy.storageBytes,
          version: 0,
        },
        new StripeEntitlementOutbox(writer),
        new SubscriptionRecordOutbox(writer),
      ),
      free.legacy,
      { seats: free.seats, storageBytes: free.storageBytes },
    );
  },
};

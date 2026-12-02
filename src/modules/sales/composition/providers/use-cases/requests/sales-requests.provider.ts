import { CONFIG, InternalHttpClient, InternalTokenSigner, PinoLogger } from '@cadenway/nest-common';
import {
  SystemTransactionRunner,
  TenantTransactionRunner,
  type DatabaseSchema,
} from '@cadenway/nest-common/database';
import { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetSubscriptionSummary } from '../../../../../payments/public/subscriptions/get-subscription-summary.js';
import { CheckOrganizationDeleted } from '../../../../../tombstones/public/tombstones/check-organization-deleted.js';
import { GetMeasuredUsage } from '../../../../../usage/public/usage/get-measured-usage.js';
import { EraseSalesRequests } from '../../../../application/use-cases/commands/requests/erase-sales-requests/erase-sales-requests.use-case.js';
import { SubmitSalesRequest } from '../../../../application/use-cases/commands/requests/submit-sales-request/submit-sales-request.use-case.js';
import { createIdentityVerifiedEmailReader } from '../../../../infrastructure/adapters/identity/identity-verified-email.adapter.js';
import { SalesRequestErasureWorker } from '../../../../infrastructure/adapters/workers/sales-request-erasure-worker.adapter.js';
import { SalesRequestOutbox } from '../../../../infrastructure/messaging/outbox/requests/sales-request-outbox.adapter.js';
import { DrizzleSalesRequestRetention } from '../../../../infrastructure/persistence/drizzle/repositories/requests/drizzle-sales-request-retention.repository.js';
import { DrizzleSalesRequestUnitOfWork } from '../../../../infrastructure/persistence/drizzle/transactions/requests/drizzle-sales-request.unit-of-work.js';

/** Enables sales requests with Identity, the committed plan and the measured seats. */
export const submitSalesRequestProvider: FactoryProvider<SubmitSalesRequest | null> = {
  provide: SubmitSalesRequest,
  inject: [
    CONFIG,
    TenantTransactionRunner,
    OutboxWriter,
    GetSubscriptionSummary,
    GetMeasuredUsage,
    CheckOrganizationDeleted,
  ],
  useFactory: async (
    config: AppConfig,
    tenant: TenantTransactionRunner<DatabaseSchema>,
    writer: OutboxWriter,
    summary: GetSubscriptionSummary,
    usage: GetMeasuredUsage,
    deleted: CheckOrganizationDeleted,
  ): Promise<SubmitSalesRequest | null> => {
    if (!config.BILLING_SALES_REQUESTS_ENABLED) return null;
    const { IDENTITY_SERVICE_URL: baseUrl, INTERNAL_TOKEN_PRIVATE_JWK: privateJwk } = config;
    if (baseUrl === undefined || privateJwk === undefined) {
      throw new Error('Sales request configuration is incomplete.');
    }
    const signer = await InternalTokenSigner.create({ issuer: 'billing-service', privateJwk });
    return new SubmitSalesRequest(
      new DrizzleSalesRequestUnitOfWork(tenant, new SalesRequestOutbox(writer), {
        isDeleted: (organizationId) => deleted.execute({ organizationId }),
      }),
      createIdentityVerifiedEmailReader(
        new InternalHttpClient({ service: 'identity-service', baseUrl, signer }),
      ),
      {
        read: async (organizationId) => {
          const [plan, measured] = await Promise.all([
            summary.execute({ organizationId }),
            usage.execute({ organizationId }),
          ]);
          if (plan === null || measured === null) return null;
          return {
            currentPlan: plan.plan,
            seatQuantity: plan.seatQuantity,
            seatsInUse: measured.seatsInUse,
          };
        },
      },
    );
  },
};

/** Runs the erasure of expired sales request data in every replica. */
export const salesRequestErasureWorkerProvider: FactoryProvider<SalesRequestErasureWorker> = {
  provide: SalesRequestErasureWorker,
  inject: [SystemTransactionRunner, PinoLogger],
  useFactory: (
    system: SystemTransactionRunner<DatabaseSchema>,
    logger: PinoLogger,
  ): SalesRequestErasureWorker => {
    const erasure = new EraseSalesRequests(new DrizzleSalesRequestRetention(system));
    return new SalesRequestErasureWorker(() => erasure.execute(), logger);
  },
};

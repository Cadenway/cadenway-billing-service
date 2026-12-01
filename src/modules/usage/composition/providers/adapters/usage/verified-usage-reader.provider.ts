import { CONFIG } from '@cadenway/nest-common';
import { TenantTransactionRunner } from '@cadenway/nest-common/database';
import type { DatabaseSchema } from '@cadenway/nest-common/database';
import { EventConsumers, MessagingConnection } from '@cadenway/nest-messaging';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { sameAdvisoryObservation } from '../../../../application/models/rebuild/usage-advisory-observation.model.js';
import type { ActiveUsageReader } from '../../../../application/ports/outbound/persistence/usage/active-usage-reader.port.js';
import { BillingUsageBrokerProof } from '../../../../infrastructure/adapters/jetstream/billing-usage-broker-proof.adapter.js';
import { JetStreamUsageBrokerProgressAdapter } from '../../../../infrastructure/adapters/jetstream/jetstream-usage-broker-progress.adapter.js';
import { DrizzleActiveUsageReader } from '../../../../infrastructure/persistence/drizzle/repositories/usage/drizzle-active-usage.repository.js';
import { usageObservationHandlerNames } from '../../../../presentation/messaging/handlers/observations/usage-observation-events.handler.js';
import { VERIFIED_USAGE_READER } from '../../../tokens/usage/verified-usage-reader.token.js';

const advisoryReadTimeoutMs = 1_000;

/**
 * Reads the ready projection only when a bounded JetStream sample proves continuity against the
 * selected generation; answers `null` otherwise, and always while usage ingestion is disabled.
 */
export const verifiedUsageReaderProvider: FactoryProvider<ActiveUsageReader> = {
  provide: VERIFIED_USAGE_READER,
  inject: [TenantTransactionRunner, MessagingConnection, EventConsumers, CONFIG],
  useFactory: (
    runner: TenantTransactionRunner<DatabaseSchema>,
    broker: MessagingConnection,
    consumers: EventConsumers,
    config: AppConfig,
  ): ActiveUsageReader => {
    if (!config.BILLING_USAGE_ENABLED) return { read: () => Promise.resolve(null) };
    const reader = new DrizzleActiveUsageReader(runner);
    const samples = new JetStreamUsageBrokerProgressAdapter(
      broker,
      consumers,
      usageObservationHandlerNames,
    );
    const proof = new BillingUsageBrokerProof(usageObservationHandlerNames);
    return {
      read: async (organizationId) => {
        const sample = await samples.read(AbortSignal.timeout(advisoryReadTimeoutMs));
        if (!sample?.advisoriesClear) return null;
        return reader.read(
          organizationId,
          (frontier, advisory) =>
            sameAdvisoryObservation(advisory, sample.advisory) &&
            proof.assess(frontier, sample.progress, sample.advisoriesClear) === 'covered',
        );
      },
    };
  },
};

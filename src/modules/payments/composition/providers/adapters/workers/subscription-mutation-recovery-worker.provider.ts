import { PinoLogger } from '@cadenway/nest-common';
import { SystemTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';
import { HttpAdapterHost } from '@nestjs/core';

import type { SubscriptionMutationUnitOfWork } from '../../../../application/ports/outbound/transactions/subscriptions/subscription-mutation-unit-of-work.port.js';
import type { SubscriptionMutationRunner } from '../../../../application/services/subscriptions/subscription-mutation-runner.service.js';
import { RecoverSubscriptionMutations } from '../../../../application/use-cases/commands/subscriptions/recover-subscription-mutations/recover-subscription-mutations.use-case.js';
import { ReconcileSeatCoverage } from '../../../../application/use-cases/commands/subscriptions/reconcile-seat-coverage/reconcile-seat-coverage.use-case.js';
import { SweepSeatCoverage } from '../../../../application/use-cases/commands/subscriptions/sweep-seat-coverage/sweep-seat-coverage.use-case.js';
import { DrizzleSeatCoverageCandidates } from '../../../../infrastructure/persistence/drizzle/repositories/subscriptions/drizzle-seat-coverage-candidates.repository.js';
import { runStripeBillingScope } from '../../../../infrastructure/adapters/stripe/run-stripe-billing-scope.adapter.js';
import { SubscriptionMutationRecoveryWorker } from '../../../../infrastructure/adapters/workers/subscription-mutation-recovery-worker.adapter.js';
import { SUBSCRIPTION_MUTATION_RUNNER } from '../../../tokens/subscriptions/subscription-mutation-runner.token.js';
import { SUBSCRIPTION_MUTATION_STORE } from '../../../tokens/subscriptions/subscription-mutation-store.token.js';
import { SUBSCRIPTION_RECORD_BACKFILL } from '../../../tokens/subscriptions/subscription-record-backfill.token.js';
import type { SubscriptionRecordBackfill } from '../../../../application/services/subscriptions/subscription-record-backfill.service.js';

/** Runs the recovery of expired reservations in every replica while mutations are enabled. */
export const subscriptionMutationRecoveryWorkerProvider: FactoryProvider<SubscriptionMutationRecoveryWorker | null> =
  {
    provide: SubscriptionMutationRecoveryWorker,
    inject: [
      SUBSCRIPTION_MUTATION_STORE,
      SUBSCRIPTION_MUTATION_RUNNER,
      SUBSCRIPTION_RECORD_BACKFILL,
      ReconcileSeatCoverage,
      SystemTransactionRunner,
      HttpAdapterHost,
      PinoLogger,
    ],
    useFactory: (
      store: SubscriptionMutationUnitOfWork | null,
      runner: SubscriptionMutationRunner | null,
      backfill: SubscriptionRecordBackfill | null,
      coverage: ReconcileSeatCoverage | null,
      system: SystemTransactionRunner<DatabaseSchema>,
      host: HttpAdapterHost,
      logger: PinoLogger,
    ): SubscriptionMutationRecoveryWorker | null => {
      if (store === null || runner === null) return null;
      const recovery = new RecoverSubscriptionMutations(
        { findExpired: (limit) => runStripeBillingScope(null, () => store.findExpired(limit)) },
        {
          recover: (organizationId, reservationId) =>
            runStripeBillingScope(organizationId, () =>
              runner.recover(organizationId, reservationId),
            ),
        },
        backfill === null
          ? undefined
          : {
              findMissing: (after, limit) =>
                runStripeBillingScope(null, () => backfill.findMissing(after, limit)),
              ensure: (organizationId) =>
                runStripeBillingScope(organizationId, () => backfill.ensure(organizationId)),
            },
      );
      const candidates = new DrizzleSeatCoverageCandidates(system);
      const sweep =
        coverage === null
          ? null
          : new SweepSeatCoverage(
              {
                renewals: (after, limit) =>
                  runStripeBillingScope(null, () => candidates.renewals(after, limit)),
                page: (after, limit) =>
                  runStripeBillingScope(null, () => candidates.page(after, limit)),
              },
              (organizationId) =>
                runStripeBillingScope(organizationId, () => coverage.execute({ organizationId })),
            );
      return new SubscriptionMutationRecoveryWorker(
        async () => (await recovery.execute()) + ((await sweep?.execute()) ?? 0),
        host,
        logger,
      );
    },
  };

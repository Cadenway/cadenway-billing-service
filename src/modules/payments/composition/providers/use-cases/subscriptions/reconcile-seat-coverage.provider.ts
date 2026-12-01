import type { FactoryProvider } from '@nestjs/common';

import type { ActiveSeatReader } from '../../../../application/ports/outbound/providers/subscriptions/active-seat-reader.port.js';
import type { SubscriptionMutationRunner } from '../../../../application/services/subscriptions/subscription-mutation-runner.service.js';
import { ReconcileSeatCoverage } from '../../../../application/use-cases/commands/subscriptions/reconcile-seat-coverage/reconcile-seat-coverage.use-case.js';
import { ACTIVE_SEAT_READER } from '../../../tokens/subscriptions/active-seat-reader.token.js';
import { SUBSCRIPTION_MUTATION_RUNNER } from '../../../tokens/subscriptions/subscription-mutation-runner.token.js';

/** Enables seat coverage with the mutation protocol and Organization's seat count. */
export const reconcileSeatCoverageProvider: FactoryProvider<ReconcileSeatCoverage | null> = {
  provide: ReconcileSeatCoverage,
  inject: [SUBSCRIPTION_MUTATION_RUNNER, ACTIVE_SEAT_READER],
  useFactory: (
    runner: SubscriptionMutationRunner | null,
    seats: ActiveSeatReader | null,
  ): ReconcileSeatCoverage | null =>
    runner === null || seats === null ? null : new ReconcileSeatCoverage(runner, seats),
};

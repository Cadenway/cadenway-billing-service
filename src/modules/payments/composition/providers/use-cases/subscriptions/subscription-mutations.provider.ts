import { CONFIG } from '@cadenway/nest-common';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetFreePlan } from '../../../../../plans/public/limits/get-free-plan.js';
import type { ActiveSeatReader } from '../../../../application/ports/outbound/providers/subscriptions/active-seat-reader.port.js';
import type { SubscriptionMutationRunner } from '../../../../application/services/subscriptions/subscription-mutation-runner.service.js';
import { CancelBillingPlanChange } from '../../../../application/use-cases/commands/subscriptions/cancel-billing-plan-change/cancel-billing-plan-change.use-case.js';
import { CancelBillingSeatChange } from '../../../../application/use-cases/commands/subscriptions/cancel-billing-seat-change/cancel-billing-seat-change.use-case.js';
import { ScheduleBillingPlanChange } from '../../../../application/use-cases/commands/subscriptions/schedule-billing-plan-change/schedule-billing-plan-change.use-case.js';
import { UpdateBillingSeats } from '../../../../application/use-cases/commands/subscriptions/update-billing-seats/update-billing-seats.use-case.js';
import { ACTIVE_SEAT_READER } from '../../../tokens/subscriptions/active-seat-reader.token.js';
import { SUBSCRIPTION_MUTATION_RUNNER } from '../../../tokens/subscriptions/subscription-mutation-runner.token.js';

/** Enables seat changes with the protocol and Organization's seat count, `null` otherwise. */
export const updateBillingSeatsProvider: FactoryProvider<UpdateBillingSeats | null> = {
  provide: UpdateBillingSeats,
  inject: [CONFIG, SUBSCRIPTION_MUTATION_RUNNER, ACTIVE_SEAT_READER],
  useFactory: (
    config: AppConfig,
    runner: SubscriptionMutationRunner | null,
    seats: ActiveSeatReader | null,
  ): UpdateBillingSeats | null =>
    runner === null || seats === null
      ? null
      : new UpdateBillingSeats(runner, seats, config.BILLING_SEAT_DECREASE_ENABLED),
};

/** Enables the cancellation of a scheduled seat decrease. */
export const cancelBillingSeatChangeProvider: FactoryProvider<CancelBillingSeatChange | null> = {
  provide: CancelBillingSeatChange,
  inject: [SUBSCRIPTION_MUTATION_RUNNER],
  useFactory: (runner: SubscriptionMutationRunner | null): CancelBillingSeatChange | null =>
    runner === null ? null : new CancelBillingSeatChange(runner),
};

/** Enables the scheduled return to Free with the Free limits Billing would commit. */
export const scheduleBillingPlanChangeProvider: FactoryProvider<ScheduleBillingPlanChange | null> =
  {
    provide: ScheduleBillingPlanChange,
    inject: [CONFIG, SUBSCRIPTION_MUTATION_RUNNER, ACTIVE_SEAT_READER, GetFreePlan],
    useFactory: (
      config: AppConfig,
      runner: SubscriptionMutationRunner | null,
      seats: ActiveSeatReader | null,
      plans: GetFreePlan,
    ): ScheduleBillingPlanChange | null => {
      if (runner === null || seats === null) return null;
      const free = plans.execute();
      return new ScheduleBillingPlanChange(runner, seats, {
        returnEnabled: config.BILLING_STRIPE_FREE_RETURN_ENABLED,
        freeLimits: { seats: free.seats, storageBytes: free.storageBytes },
      });
    },
  };

/** Enables the cancellation of a scheduled return to Free. */
export const cancelBillingPlanChangeProvider: FactoryProvider<CancelBillingPlanChange | null> = {
  provide: CancelBillingPlanChange,
  inject: [SUBSCRIPTION_MUTATION_RUNNER],
  useFactory: (runner: SubscriptionMutationRunner | null): CancelBillingPlanChange | null =>
    runner === null ? null : new CancelBillingPlanChange(runner),
};

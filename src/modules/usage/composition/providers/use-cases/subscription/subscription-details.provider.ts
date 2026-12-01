import type { FactoryProvider } from '@nestjs/common';

import { ReadSubscriptionDetails } from '../../../../../payments/public/subscriptions/read-subscription-details.js';
import { ScheduleBillingPlanChange } from '../../../../../payments/public/subscriptions/schedule-billing-plan-change.js';
import type { ActiveUsageReader } from '../../../../application/ports/outbound/persistence/usage/active-usage-reader.port.js';
import { ScheduleReturnToFree } from '../../../../application/use-cases/commands/subscription/schedule-return-to-free/schedule-return-to-free.use-case.js';
import { GetBillingSubscriptionDetails } from '../../../../application/use-cases/queries/subscription/get-billing-subscription-details/get-billing-subscription-details.use-case.js';
import { VERIFIED_USAGE_READER } from '../../../tokens/usage/verified-usage-reader.token.js';

/** Binds the details to the verified usage and the Payments details. */
export const getBillingSubscriptionDetailsProvider: FactoryProvider<GetBillingSubscriptionDetails> =
  {
    provide: GetBillingSubscriptionDetails,
    inject: [VERIFIED_USAGE_READER, ReadSubscriptionDetails],
    useFactory: (
      usage: ActiveUsageReader,
      details: ReadSubscriptionDetails,
    ): GetBillingSubscriptionDetails =>
      new GetBillingSubscriptionDetails(usage, {
        read: async (organizationId) => {
          const read = await details.execute({ organizationId });
          return read === null ? null : { ...read };
        },
      }),
  };

/** Binds the return to Free to the verified usage and the Payments mutation, when enabled. */
export const scheduleReturnToFreeProvider: FactoryProvider<ScheduleReturnToFree | null> = {
  provide: ScheduleReturnToFree,
  inject: [VERIFIED_USAGE_READER, ScheduleBillingPlanChange],
  useFactory: (
    usage: ActiveUsageReader,
    scheduler: ScheduleBillingPlanChange | null,
  ): ScheduleReturnToFree | null =>
    scheduler === null
      ? null
      : new ScheduleReturnToFree(usage, { schedule: (input) => scheduler.execute(input) }),
};

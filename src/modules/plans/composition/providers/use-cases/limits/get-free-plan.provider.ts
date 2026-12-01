import { CONFIG } from '@cadenway/nest-common';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { GetFreePlan } from '../../../../application/use-cases/queries/limits/get-free-plan/get-free-plan.use-case.js';

/** Provides the Free allowance, current once the Free limits migration is enabled. */
export const getFreePlanProvider: FactoryProvider<GetFreePlan> = {
  provide: GetFreePlan,
  inject: [CONFIG],
  useFactory: (config: AppConfig): GetFreePlan =>
    new GetFreePlan(config.BILLING_NEW_FREE_LIMITS_ENABLED),
};

import type { FactoryProvider } from '@nestjs/common';

import type { ActiveUsageReader } from '../../../../application/ports/outbound/persistence/usage/active-usage-reader.port.js';
import { GetMeasuredUsage } from '../../../../application/use-cases/queries/usage/get-measured-usage/get-measured-usage.use-case.js';
import { VERIFIED_USAGE_READER } from '../../../tokens/usage/verified-usage-reader.token.js';

/** Binds the measured usage to the verified reader. */
export const getMeasuredUsageProvider: FactoryProvider<GetMeasuredUsage> = {
  provide: GetMeasuredUsage,
  inject: [VERIFIED_USAGE_READER],
  useFactory: (usage: ActiveUsageReader): GetMeasuredUsage => new GetMeasuredUsage(usage),
};

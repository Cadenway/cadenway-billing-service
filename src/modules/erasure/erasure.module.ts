import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module.js';
import { SalesModule } from '../sales/sales.module.js';
import { TombstonesModule } from '../tombstones/tombstones.module.js';
import { UsageModule } from '../usage/usage.module.js';
import {
  eraseDeletedOrganizationProvider,
  organizationErasureWorkerProvider,
} from './composition/providers/use-cases/erasure/organization-erasure.provider.js';

/** Erases the Billing rows of organizations deleted for good. See `MODULE.md`. */
@Module({
  imports: [TombstonesModule, PaymentsModule, UsageModule, SalesModule],
  providers: [eraseDeletedOrganizationProvider, organizationErasureWorkerProvider],
})
export class ErasureModule {}

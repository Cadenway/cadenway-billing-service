import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module.js';
import { TombstonesModule } from '../tombstones/tombstones.module.js';
import { UsageModule } from '../usage/usage.module.js';
import { EraseOrganizationSalesRequests } from './application/use-cases/commands/erasure/erase-organization-sales-requests/erase-organization-sales-requests.use-case.js';
import { eraseOrganizationSalesRequestsProvider } from './composition/providers/use-cases/erasure/erase-organization-sales-requests.provider.js';
import {
  salesRequestErasureWorkerProvider,
  submitSalesRequestProvider,
} from './composition/providers/use-cases/requests/sales-requests.provider.js';
import { BillingSalesRequestsController } from './presentation/http/controllers/requests/billing-sales-requests.controller.js';

/** Owns Enterprise sales requests and their restricted event. See `MODULE.md`. */
@Module({
  imports: [PaymentsModule, UsageModule, TombstonesModule],
  controllers: [BillingSalesRequestsController],
  providers: [
    submitSalesRequestProvider,
    salesRequestErasureWorkerProvider,
    eraseOrganizationSalesRequestsProvider,
  ],
  exports: [EraseOrganizationSalesRequests],
})
export class SalesModule {}

import { Module } from '@nestjs/common';

import { PaymentsModule } from '../payments/payments.module.js';
import { UsageModule } from '../usage/usage.module.js';
import {
  salesRequestErasureWorkerProvider,
  submitSalesRequestProvider,
} from './composition/providers/use-cases/requests/sales-requests.provider.js';
import { BillingSalesRequestsController } from './presentation/http/controllers/requests/billing-sales-requests.controller.js';

/** Owns Enterprise sales requests and their restricted event. See `MODULE.md`. */
@Module({
  imports: [PaymentsModule, UsageModule],
  controllers: [BillingSalesRequestsController],
  providers: [submitSalesRequestProvider, salesRequestErasureWorkerProvider],
})
export class SalesModule {}

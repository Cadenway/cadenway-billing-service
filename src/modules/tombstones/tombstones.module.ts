import { Module } from '@nestjs/common';

import { CompleteOrganizationErasure } from './application/use-cases/commands/erasure/complete-organization-erasure/complete-organization-erasure.use-case.js';
import { PostponeOrganizationErasure } from './application/use-cases/commands/erasure/postpone-organization-erasure/postpone-organization-erasure.use-case.js';
import { RecordErasedStripeCustomer } from './application/use-cases/commands/erasure/record-erased-stripe-customer/record-erased-stripe-customer.use-case.js';
import { ListPendingErasures } from './application/use-cases/queries/erasure/list-pending-erasures/list-pending-erasures.use-case.js';
import { CheckDeletedStripeCustomer } from './application/use-cases/queries/tombstones/check-deleted-stripe-customer/check-deleted-stripe-customer.use-case.js';
import { CheckOrganizationDeleted } from './application/use-cases/queries/tombstones/check-organization-deleted/check-organization-deleted.use-case.js';
import {
  deletedOrganizationRecoveryWorkerProvider,
  organizationDeletedHandlerProvider,
} from './composition/providers/adapters/recovery/deleted-organization-recovery.provider.js';
import {
  checkDeletedStripeCustomerProvider,
  checkOrganizationDeletedProvider,
  completeOrganizationErasureProvider,
  listPendingErasuresProvider,
  postponeOrganizationErasureProvider,
  recordErasedStripeCustomerProvider,
  recordOrganizationDeletionProvider,
} from './composition/providers/use-cases/tombstones/organization-tombstones.provider.js';

/** Owns the tombstones of organizations deleted for good. See `MODULE.md`. */
@Module({
  providers: [
    recordOrganizationDeletionProvider,
    checkOrganizationDeletedProvider,
    checkDeletedStripeCustomerProvider,
    listPendingErasuresProvider,
    recordErasedStripeCustomerProvider,
    completeOrganizationErasureProvider,
    postponeOrganizationErasureProvider,
    organizationDeletedHandlerProvider,
    deletedOrganizationRecoveryWorkerProvider,
  ],
  exports: [
    CheckOrganizationDeleted,
    CheckDeletedStripeCustomer,
    ListPendingErasures,
    RecordErasedStripeCustomer,
    CompleteOrganizationErasure,
    PostponeOrganizationErasure,
  ],
})
export class TombstonesModule {}

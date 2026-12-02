import { Module } from '@nestjs/common';

import { CompleteOrganizationErasure } from './application/use-cases/commands/erasure/complete-organization-erasure/complete-organization-erasure.use-case.js';
import { PostponeOrganizationErasure } from './application/use-cases/commands/erasure/postpone-organization-erasure/postpone-organization-erasure.use-case.js';
import { ExcludeOrganizationWriters } from './application/use-cases/commands/tombstones/exclude-organization-writers/exclude-organization-writers.use-case.js';
import { RecordErasedStripeReferences } from './application/use-cases/commands/erasure/record-erased-stripe-references/record-erased-stripe-references.use-case.js';
import { ListPendingErasures } from './application/use-cases/queries/erasure/list-pending-erasures/list-pending-erasures.use-case.js';
import { CheckDeletedStripeCheckout } from './application/use-cases/queries/tombstones/check-deleted-stripe-checkout/check-deleted-stripe-checkout.use-case.js';
import { CheckDeletedStripeCustomer } from './application/use-cases/queries/tombstones/check-deleted-stripe-customer/check-deleted-stripe-customer.use-case.js';
import { CheckOrganizationDeleted } from './application/use-cases/queries/tombstones/check-organization-deleted/check-organization-deleted.use-case.js';
import {
  deletedOrganizationRecoveryWorkerProvider,
  organizationDeletedHandlerProvider,
} from './composition/providers/adapters/recovery/deleted-organization-recovery.provider.js';
import {
  checkDeletedStripeCheckoutProvider,
  checkDeletedStripeCustomerProvider,
  checkOrganizationDeletedProvider,
  completeOrganizationErasureProvider,
  excludeOrganizationWritersProvider,
  listPendingErasuresProvider,
  postponeOrganizationErasureProvider,
  recordErasedStripeReferencesProvider,
  recordOrganizationDeletionProvider,
} from './composition/providers/use-cases/tombstones/organization-tombstones.provider.js';

/** Owns the tombstones of organizations deleted for good. See `MODULE.md`. */
@Module({
  providers: [
    recordOrganizationDeletionProvider,
    checkOrganizationDeletedProvider,
    excludeOrganizationWritersProvider,
    checkDeletedStripeCheckoutProvider,
    checkDeletedStripeCustomerProvider,
    listPendingErasuresProvider,
    recordErasedStripeReferencesProvider,
    completeOrganizationErasureProvider,
    postponeOrganizationErasureProvider,
    organizationDeletedHandlerProvider,
    deletedOrganizationRecoveryWorkerProvider,
  ],
  exports: [
    CheckOrganizationDeleted,
    ExcludeOrganizationWriters,
    CheckDeletedStripeCustomer,
    CheckDeletedStripeCheckout,
    ListPendingErasures,
    RecordErasedStripeReferences,
    CompleteOrganizationErasure,
    PostponeOrganizationErasure,
  ],
})
export class TombstonesModule {}

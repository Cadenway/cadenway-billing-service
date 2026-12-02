import {
  SystemTransactionRunner,
  TenantTransactionRunner,
  type DatabaseSchema,
} from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import { CompleteOrganizationErasure } from '../../../../application/use-cases/commands/erasure/complete-organization-erasure/complete-organization-erasure.use-case.js';
import { PostponeOrganizationErasure } from '../../../../application/use-cases/commands/erasure/postpone-organization-erasure/postpone-organization-erasure.use-case.js';
import { RecordErasedStripeReferences } from '../../../../application/use-cases/commands/erasure/record-erased-stripe-references/record-erased-stripe-references.use-case.js';
import { ExcludeOrganizationWriters } from '../../../../application/use-cases/commands/tombstones/exclude-organization-writers/exclude-organization-writers.use-case.js';
import { RecordOrganizationDeletion } from '../../../../application/use-cases/commands/tombstones/record-organization-deletion/record-organization-deletion.use-case.js';
import { ListPendingErasures } from '../../../../application/use-cases/queries/erasure/list-pending-erasures/list-pending-erasures.use-case.js';
import { CheckDeletedStripeCheckout } from '../../../../application/use-cases/queries/tombstones/check-deleted-stripe-checkout/check-deleted-stripe-checkout.use-case.js';
import { CheckDeletedStripeCustomer } from '../../../../application/use-cases/queries/tombstones/check-deleted-stripe-customer/check-deleted-stripe-customer.use-case.js';
import { CheckOrganizationDeleted } from '../../../../application/use-cases/queries/tombstones/check-organization-deleted/check-organization-deleted.use-case.js';
import { DrizzleOrganizationErasureLedger } from '../../../../infrastructure/persistence/drizzle/repositories/erasure/drizzle-organization-erasure-ledger.repository.js';
import { DrizzleOrganizationTombstoneRepository } from '../../../../infrastructure/persistence/drizzle/repositories/tombstones/drizzle-organization-tombstone.repository.js';

const runners = [TenantTransactionRunner, SystemTransactionRunner];

/** Records tombstones in the caller's tenant transaction. */
export const recordOrganizationDeletionProvider: FactoryProvider<RecordOrganizationDeletion> = {
  provide: RecordOrganizationDeletion,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): RecordOrganizationDeletion =>
    new RecordOrganizationDeletion(new DrizzleOrganizationTombstoneRepository(tenant, system)),
};

/** The guard every Billing writer of organization rows checks, whatever the deletion flag. */
export const checkOrganizationDeletedProvider: FactoryProvider<CheckOrganizationDeleted> = {
  provide: CheckOrganizationDeleted,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): CheckOrganizationDeleted =>
    new CheckOrganizationDeleted(new DrizzleOrganizationTombstoneRepository(tenant, system)),
};

/** The exclusive fence the erasure takes before reading what remains of an organization. */
export const excludeOrganizationWritersProvider: FactoryProvider<ExcludeOrganizationWriters> = {
  provide: ExcludeOrganizationWriters,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): ExcludeOrganizationWriters =>
    new ExcludeOrganizationWriters(new DrizzleOrganizationTombstoneRepository(tenant, system)),
};

/** The lookup of Stripe deliveries for the customers of deleted organizations. */
export const checkDeletedStripeCustomerProvider: FactoryProvider<CheckDeletedStripeCustomer> = {
  provide: CheckDeletedStripeCustomer,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): CheckDeletedStripeCustomer =>
    new CheckDeletedStripeCustomer(new DrizzleOrganizationTombstoneRepository(tenant, system)),
};

/** The lookup of Checkout deliveries for the sessions of deleted organizations. */
export const checkDeletedStripeCheckoutProvider: FactoryProvider<CheckDeletedStripeCheckout> = {
  provide: CheckDeletedStripeCheckout,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): CheckDeletedStripeCheckout =>
    new CheckDeletedStripeCheckout(new DrizzleOrganizationTombstoneRepository(tenant, system)),
};

/** Lists the due erasures. */
export const listPendingErasuresProvider: FactoryProvider<ListPendingErasures> = {
  provide: ListPendingErasures,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): ListPendingErasures =>
    new ListPendingErasures(new DrizzleOrganizationErasureLedger(tenant, system)),
};

/** Keeps the Stripe customer and Checkouts of a deleted organization. */
export const recordErasedStripeReferencesProvider: FactoryProvider<RecordErasedStripeReferences> = {
  provide: RecordErasedStripeReferences,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): RecordErasedStripeReferences =>
    new RecordErasedStripeReferences(new DrizzleOrganizationErasureLedger(tenant, system)),
};

/** Marks erasures complete. */
export const completeOrganizationErasureProvider: FactoryProvider<CompleteOrganizationErasure> = {
  provide: CompleteOrganizationErasure,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): CompleteOrganizationErasure =>
    new CompleteOrganizationErasure(new DrizzleOrganizationErasureLedger(tenant, system)),
};

/** Postpones deferred erasures with a backoff. */
export const postponeOrganizationErasureProvider: FactoryProvider<PostponeOrganizationErasure> = {
  provide: PostponeOrganizationErasure,
  inject: runners,
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    system: SystemTransactionRunner<DatabaseSchema>,
  ): PostponeOrganizationErasure =>
    new PostponeOrganizationErasure(new DrizzleOrganizationErasureLedger(tenant, system)),
};

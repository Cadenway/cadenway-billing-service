import { CONFIG, PinoLogger, runWithOrganizationContext } from '@cadenway/nest-common';
import { TenantTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import type { AppConfig } from '../../../../../../config/app-config.js';
import { CancelDeletedOrganizationSubscription } from '../../../../../payments/public/erasure/cancel-deleted-organization-subscription.js';
import { EraseOrganizationPayments } from '../../../../../payments/public/erasure/erase-organization-payments.js';
import { EraseOrganizationSalesRequests } from '../../../../../sales/public/erasure/erase-organization-sales-requests.js';
import { CompleteOrganizationErasure } from '../../../../../tombstones/public/erasure/complete-organization-erasure.js';
import { ListPendingErasures } from '../../../../../tombstones/public/erasure/list-pending-erasures.js';
import { PostponeOrganizationErasure } from '../../../../../tombstones/public/erasure/postpone-organization-erasure.js';
import { RecordErasedStripeReferences } from '../../../../../tombstones/public/erasure/record-erased-stripe-references.js';
import { EraseOrganizationUsage } from '../../../../../usage/public/erasure/erase-organization-usage.js';
import { EraseDeletedOrganization } from '../../../../application/use-cases/commands/erasure/erase-deleted-organization/erase-deleted-organization.use-case.js';
import { EraseDeletedOrganizations } from '../../../../application/use-cases/commands/erasure/erase-deleted-organizations/erase-deleted-organizations.use-case.js';
import { OrganizationErasureWorker } from '../../../../infrastructure/adapters/workers/organization-erasure-worker.adapter.js';
import { DrizzlePlatformRowsErasure } from '../../../../infrastructure/persistence/drizzle/transactions/erasure/drizzle-platform-rows-erasure.transaction.js';

/** Runs Billing's own work for one organization, as the `billing-service` system actor. */
function asBilling<T>(organizationId: string | null, work: () => Promise<T>): Promise<T> {
  return runWithOrganizationContext(
    { organizationId, actor: { type: 'system', id: 'billing-service' }, role: null, scopes: [] },
    work,
  );
}

/** Binds the erasure of one deleted organization, each step in that organization's context. */
export const eraseDeletedOrganizationProvider: FactoryProvider<EraseDeletedOrganization> = {
  provide: EraseDeletedOrganization,
  inject: [
    TenantTransactionRunner,
    CancelDeletedOrganizationSubscription,
    EraseOrganizationPayments,
    EraseOrganizationUsage,
    EraseOrganizationSalesRequests,
    RecordErasedStripeReferences,
    CompleteOrganizationErasure,
  ],
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    cancel: CancelDeletedOrganizationSubscription,
    payments: EraseOrganizationPayments,
    usage: EraseOrganizationUsage,
    sales: EraseOrganizationSalesRequests,
    customers: RecordErasedStripeReferences,
    complete: CompleteOrganizationErasure,
  ): EraseDeletedOrganization => {
    const platform = new DrizzlePlatformRowsErasure(tenant);
    return new EraseDeletedOrganization(
      {
        cancel: (organizationId, erasureKey) =>
          asBilling(organizationId, () => cancel.execute({ organizationId, erasureKey })),
      },
      {
        recordStripeReferences: (organizationId, references) =>
          asBilling(organizationId, () => customers.execute({ organizationId, ...references })),
        complete: (organizationId) =>
          asBilling(organizationId, () => complete.execute({ organizationId })),
      },
      [
        {
          owner: 'payments',
          erase: (organizationId) =>
            asBilling(organizationId, () => payments.execute({ organizationId })),
        },
        {
          owner: 'usage',
          erase: (organizationId) =>
            asBilling(organizationId, () => usage.execute({ organizationId })),
        },
        {
          owner: 'sales',
          erase: (organizationId) =>
            asBilling(organizationId, () => sales.execute({ organizationId })),
        },
        {
          owner: 'platform',
          erase: (organizationId) =>
            asBilling(organizationId, () => platform.erase(organizationId)),
        },
      ],
    );
  },
};

/** Runs the erasure passes while `BILLING_ORGANIZATION_DELETION_ENABLED` is on. */
export const organizationErasureWorkerProvider: FactoryProvider<OrganizationErasureWorker | null> =
  {
    provide: OrganizationErasureWorker,
    inject: [
      CONFIG,
      EraseDeletedOrganization,
      ListPendingErasures,
      PostponeOrganizationErasure,
      PinoLogger,
    ],
    useFactory: (
      config: AppConfig,
      erase: EraseDeletedOrganization,
      pending: ListPendingErasures,
      postpone: PostponeOrganizationErasure,
      logger: PinoLogger,
    ): OrganizationErasureWorker | null => {
      if (!config.BILLING_ORGANIZATION_DELETION_ENABLED) return null;
      const pass = new EraseDeletedOrganizations(
        {
          listPending: (limit) => asBilling(null, () => pending.execute({ limit })),
          postpone: (organizationId, attempts) =>
            asBilling(organizationId, () => postpone.execute({ organizationId, attempts })),
        },
        erase,
      );
      return new OrganizationErasureWorker(() => pass.execute(), logger);
    },
  };

import { TenantTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import { CheckOrganizationDeleted } from '../../../../../tombstones/public/tombstones/check-organization-deleted.js';
import { EraseOrganizationSalesRequests } from '../../../../application/use-cases/commands/erasure/erase-organization-sales-requests/erase-organization-sales-requests.use-case.js';
import { DrizzleOrganizationSalesErasure } from '../../../../infrastructure/persistence/drizzle/transactions/erasure/drizzle-organization-sales-erasure.transaction.js';

/** Binds the batched erasure of the sales requests of a deleted organization. */
export const eraseOrganizationSalesRequestsProvider: FactoryProvider<EraseOrganizationSalesRequests> =
  {
    provide: EraseOrganizationSalesRequests,
    inject: [TenantTransactionRunner, CheckOrganizationDeleted],
    useFactory: (
      tenant: TenantTransactionRunner<DatabaseSchema>,
      deleted: CheckOrganizationDeleted,
    ): EraseOrganizationSalesRequests =>
      new EraseOrganizationSalesRequests(new DrizzleOrganizationSalesErasure(tenant), {
        isDeleted: (organizationId) => deleted.execute({ organizationId }),
      }),
  };

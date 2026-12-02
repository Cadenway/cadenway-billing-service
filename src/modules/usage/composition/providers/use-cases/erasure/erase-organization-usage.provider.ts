import { TenantTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import { CheckOrganizationDeleted } from '../../../../../tombstones/public/tombstones/check-organization-deleted.js';
import { EraseOrganizationUsage } from '../../../../application/use-cases/commands/erasure/erase-organization-usage/erase-organization-usage.use-case.js';
import { DrizzleOrganizationUsageErasure } from '../../../../infrastructure/persistence/drizzle/transactions/erasure/drizzle-organization-usage-erasure.transaction.js';

/** Binds the batched erasure of the Usage rows of a deleted organization. */
export const eraseOrganizationUsageProvider: FactoryProvider<EraseOrganizationUsage> = {
  provide: EraseOrganizationUsage,
  inject: [TenantTransactionRunner, CheckOrganizationDeleted],
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    deleted: CheckOrganizationDeleted,
  ): EraseOrganizationUsage =>
    new EraseOrganizationUsage(new DrizzleOrganizationUsageErasure(tenant), {
      isDeleted: (organizationId) => deleted.execute({ organizationId }),
    }),
};

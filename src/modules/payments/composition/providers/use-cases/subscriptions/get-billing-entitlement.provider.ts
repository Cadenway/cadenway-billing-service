import { TenantTransactionRunner, type DatabaseSchema } from '@cadenway/nest-common/database';
import type { FactoryProvider } from '@nestjs/common';

import { GetFreePlan } from '../../../../../plans/public/limits/get-free-plan.js';
import { CheckOrganizationDeleted } from '../../../../../tombstones/public/tombstones/check-organization-deleted.js';
import { GetBillingEntitlement } from '../../../../application/use-cases/queries/subscriptions/get-billing-entitlement/get-billing-entitlement.use-case.js';
import { DrizzleBillingEntitlementReader } from '../../../../infrastructure/persistence/drizzle/repositories/subscriptions/drizzle-billing-entitlement.repository.js';

/** Binds the committed entitlement reader, the shared Free baseline and the tombstones. */
export const getBillingEntitlementProvider: FactoryProvider<GetBillingEntitlement> = {
  provide: GetBillingEntitlement,
  inject: [TenantTransactionRunner, GetFreePlan, CheckOrganizationDeleted],
  useFactory: (
    tenant: TenantTransactionRunner<DatabaseSchema>,
    plans: GetFreePlan,
    deleted: CheckOrganizationDeleted,
  ): GetBillingEntitlement => {
    const reader = new DrizzleBillingEntitlementReader(tenant);
    const free = plans.execute();
    return new GetBillingEntitlement(
      (organizationId) => reader.read(organizationId),
      {
        plan: free.id,
        seatLimit: free.legacy.seats,
        storageByteLimit: free.legacy.storageBytes,
        version: 0,
      },
      { isDeleted: (organizationId) => deleted.execute({ organizationId }) },
    );
  },
};

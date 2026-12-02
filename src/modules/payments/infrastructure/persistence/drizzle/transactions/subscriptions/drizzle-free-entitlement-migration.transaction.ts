import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type TenantTransactionRunner,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { BillingEntitlement } from '../../../../../application/models/subscriptions/billing-entitlement.model.js';
import type { DeletedOrganizationReader } from '../../../../../application/ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { FreeEntitlementMigrationStore } from '../../../../../application/ports/outbound/transactions/subscriptions/free-entitlement-migration-store.port.js';
import type { StripeEntitlementOutbox } from '../../../../messaging/outbox/subscriptions/stripe-entitlement-outbox.adapter.js';
import type { SubscriptionRecordOutbox } from '../../../../messaging/outbox/subscriptions/subscription-record-outbox.adapter.js';
import { lockBillingEntitlement } from './lock-billing-entitlement.transaction.js';
import {
  lockSubscription,
  writeEntitlementSnapshot,
  writeSubscriptionRecord,
} from './subscription-record.transaction.js';

const snapshotRow = z.object({
  plan: z.enum(['free', 'team']),
  seats: z.coerce.number().int(),
  storage_bytes: z.coerce.number().int(),
  version: z.coerce.number().int().positive(),
});

/** Commits the Free limits migration under the same entitlement lock as every quota writer. */
export class DrizzleFreeEntitlementMigration implements FreeEntitlementMigrationStore {
  // #region Constructor
  /** Binds the tenant runner, the legacy baseline and both event writers. */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly legacy: BillingEntitlement,
    private readonly entitlements: Pick<StripeEntitlementOutbox, 'append'>,
    private readonly records: Pick<SubscriptionRecordOutbox, 'append'>,
    private readonly tombstones?: Pick<DeletedOrganizationReader, 'isDeleted'>,
  ) {}
  // #endregion

  // #region Methods
  /** Migrates the version-zero baseline or a former Free snapshot to the next version. */
  public migrate(
    organizationId: string,
    former: Parameters<FreeEntitlementMigrationStore['migrate']>[1],
    allowance: Parameters<FreeEntitlementMigrationStore['migrate']>[2],
  ): Promise<'migrated' | 'unchanged'> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('The Free limits migration does not match the tenant scope.');
      }
      // A deleted organization keeps no entitlement: the migration writes nothing for it.
      if ((await this.tombstones?.isDeleted(organizationId)) === true) return 'unchanged';
      await lockBillingEntitlement(scope, organizationId, 'exclusive');
      const found = await scope.client.query(
        `select plan, seats, storage_bytes, version from stripe_subscription_snapshots
         where organization_id = $1 limit 1 for update`,
        [organizationId],
      );
      const current = found.rows[0] === undefined ? null : snapshotRow.parse(found.rows[0]);
      if (
        current !== null &&
        (current.plan !== 'free' ||
          current.seats !== former.seats ||
          current.storage_bytes !== former.storageBytes)
      ) {
        return 'unchanged';
      }
      const version = (current?.version ?? 0) + 1;
      if (!Number.isSafeInteger(version)) throw new Error('Entitlement version exhausted.');
      const next: BillingEntitlement = {
        plan: 'free',
        seatLimit: allowance.seats,
        storageByteLimit: allowance.storageBytes,
        version,
      };
      await writeEntitlementSnapshot(scope, organizationId, next, false);
      await this.entitlements.append(scope, organizationId, next);

      const locked = await lockSubscription(scope, organizationId, this.legacy);
      if (locked?.exists === true && locked.reservation?.reservation_id == null) {
        const record = { ...locked.state.record, version: locked.state.record.version + 1 };
        await writeSubscriptionRecord(scope, organizationId, record);
        await this.records.append(scope, organizationId, null, { record, entitlement: next }, [
          'reconciled',
        ]);
      }
      return 'migrated';
    });
  }
  // #endregion
}

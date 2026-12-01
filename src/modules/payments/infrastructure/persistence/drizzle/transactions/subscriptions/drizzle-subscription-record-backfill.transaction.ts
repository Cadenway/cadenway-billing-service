import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type SystemTransactionRunner,
  type TenantTransactionRunner,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { BillingEntitlement } from '../../../../../application/models/subscriptions/billing-entitlement.model.js';
import type { SubscriptionRecordBackfillStore } from '../../../../../application/ports/outbound/transactions/subscriptions/subscription-record-backfill-store.port.js';
import { backfilledRecord } from '../../../../../domain/policies/subscriptions/subscription-record-sync.policy.js';
import type { SubscriptionRecordOutbox } from '../../../../messaging/outbox/subscriptions/subscription-record-outbox.adapter.js';
import { lockBillingEntitlement } from './lock-billing-entitlement.transaction.js';
import {
  emptyRecord,
  lockSubscription,
  writeSubscriptionRecord,
} from './subscription-record.transaction.js';

const bindingRow = z.object({
  customer_id: z.string(),
  subscription_id: z.string(),
  version: z.coerce.number().int().positive(),
});

/** Creates missing subscription records under the same locks as settlement and mutations. */
export class DrizzleSubscriptionRecordBackfill implements SubscriptionRecordBackfillStore {
  // #region Constructor
  /** Binds the runners, the legacy baseline and the v2 outbox. */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly system: SystemTransactionRunner<DatabaseSchema>,
    private readonly legacy: BillingEntitlement,
    private readonly outbox: Pick<SubscriptionRecordOutbox, 'append'>,
  ) {}
  // #endregion

  // #region Methods
  /** Uses the snapshot, binding and record tables in one bounded system read. */
  public findMissing(after: string | null, limit: number): Promise<readonly string[]> {
    assertNoActiveTransaction();
    return this.system.run(
      async (scope) => {
        const result = await scope.client.query(
          `select s.organization_id
           from stripe_subscription_snapshots s
           join stripe_bindings b on b.organization_id = s.organization_id
           left join subscription_records r on r.organization_id = s.organization_id
           where s.plan = 'team' and r.organization_id is null
             and ($1::uuid is null or s.organization_id > $1::uuid)
           order by s.organization_id
           limit $2`,
          [after, limit],
        );
        return z
          .array(z.object({ organization_id: z.uuid() }))
          .parse(result.rows)
          .map((row) => row.organization_id);
      },
      { readOnly: true },
    );
  }

  /** Inserts the record only for the binding read and a committed Team entitlement. */
  public insertMissing(
    organizationId: string,
    binding: Parameters<SubscriptionRecordBackfillStore['insertMissing']>[1],
    observed: Parameters<SubscriptionRecordBackfillStore['insertMissing']>[2],
  ): Promise<boolean> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
        throw new Error('Subscription record backfill does not match the tenant scope.');
      }
      await lockBillingEntitlement(scope, organizationId, 'exclusive');
      const bindings = await scope.client.query(
        `select customer_id, subscription_id, version from stripe_bindings
         where organization_id = $1 limit 1 for update`,
        [organizationId],
      );
      const current = bindings.rows[0] === undefined ? null : bindingRow.parse(bindings.rows[0]);
      if (
        current?.version !== binding.revision ||
        current.customer_id !== binding.binding.customerId ||
        current.subscription_id !== binding.binding.subscriptionId ||
        observed.subscriptionId !== current.subscription_id
      ) {
        return false;
      }
      const locked = await lockSubscription(scope, organizationId, this.legacy, {
        missingTeam: 'accept',
      });
      if (locked === null) return false;
      if (locked.exists) return true;
      if (locked.state.entitlement.plan !== 'team') return false;
      const started = backfilledRecord(emptyRecord(), observed);
      if (started === null) return false;
      await writeSubscriptionRecord(scope, organizationId, started.record);
      await this.outbox.append(
        scope,
        organizationId,
        null,
        { record: started.record, entitlement: locked.state.entitlement },
        started.changes,
      );
      return true;
    });
  }
  // #endregion
}

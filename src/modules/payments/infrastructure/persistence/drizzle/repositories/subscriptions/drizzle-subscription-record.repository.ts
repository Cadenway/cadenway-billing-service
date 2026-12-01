import type { DatabaseSchema, TenantTransactionRunner } from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { BillingEntitlement } from '../../../../../application/models/subscriptions/billing-entitlement.model.js';
import type { BoundSubscription } from '../../../../../application/models/subscriptions/bound-subscription.model.js';
import type { SubscriptionRecordReader } from '../../../../../application/ports/outbound/persistence/subscriptions/subscription-record-reader.port.js';
import { lockSubscription } from '../../transactions/subscriptions/subscription-record.transaction.js';

/** Reads the tenant's committed subscription in one read-only transaction. */
export class DrizzleSubscriptionRecordReader implements SubscriptionRecordReader {
  // #region Constructor
  /** Receives the tenant runner and the legacy Free baseline of version zero. */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly legacy: BillingEntitlement,
  ) {}
  // #endregion

  // #region Methods
  /** Reads only the signed tenant; a Team entitlement without a record is unavailable. */
  public read(organizationId: string): Promise<BoundSubscription | null> {
    return this.tenant.run(
      async (scope) => {
        if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
          throw new Error('Subscription record organization does not match its tenant scope.');
        }
        const locked = await lockSubscription(scope, organizationId, this.legacy, { lock: false });
        if (locked === null) return null;
        const binding = await scope.client.query(
          'select customer_id from stripe_bindings where organization_id = $1 limit 1',
          [organizationId],
        );
        const customer = z.object({ customer_id: z.string() }).optional().parse(binding.rows[0]);
        return { committed: locked.state, customerId: customer?.customer_id ?? null };
      },
      { readOnly: true },
    );
  }
  // #endregion
}

import {
  eventSchemas as billingEvents,
  SUBSCRIPTION_CHANGED_V2,
} from '@cadenway/contracts/events/billing-service';
import type { DatabaseSchema, TransactionScope } from '@cadenway/nest-common/database';
import type { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';

import type { CommittedSubscription } from '../../../../application/models/subscriptions/committed-subscription.model.js';
import type { SubscriptionChange } from '../../../../domain/value-objects/subscriptions/subscription-change.value-object.js';

/**
 * Appends `subscription.changed.v2` for a new subscription record version, in the same tenant
 * transaction as the record. The actor is the owner for a change made from the owner's request
 * and the Billing system actor otherwise.
 */
export class SubscriptionRecordOutbox {
  // #region Constructor
  /** Uses the writer that validates the payload and supplies the event identity. */
  public constructor(private readonly writer: Pick<OutboxWriter, 'append'>) {}
  // #endregion

  // #region Methods
  /** Persists every member of the record after the change, with the facts it records. */
  public async append(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
    actorId: string | null,
    state: CommittedSubscription,
    changes: readonly SubscriptionChange[],
  ): Promise<void> {
    if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
      throw new Error('Subscription record events require the organization transaction.');
    }
    const { record, entitlement } = state;
    await this.writer.append(scope, billingEvents, SUBSCRIPTION_CHANGED_V2, {
      organizationId,
      actor:
        actorId === null
          ? { type: 'system', id: 'billing-service' }
          : { type: 'user', id: actorId },
      version: record.version,
      changes: [...new Set(changes)],
      plan: record.plan,
      status: record.status,
      price:
        record.price === null
          ? null
          : {
              interval: record.price.interval,
              unitAmountMinorUnits: record.price.unitAmountMinorUnits,
              currency: record.price.currency,
            },
      billingPeriod:
        record.billingPeriod === null
          ? null
          : {
              start: record.billingPeriod.start.toISOString(),
              end: record.billingPeriod.end.toISOString(),
            },
      seatQuantity: record.seatQuantity,
      seatLimit: entitlement.seatLimit,
      storageByteLimit: entitlement.storageByteLimit,
      entitlementVersion: entitlement.version,
      scheduledSeatChange:
        record.scheduledSeatChange === null
          ? null
          : {
              requestedQuantity: record.scheduledSeatChange.requestedQuantity,
              quantity: record.scheduledSeatChange.quantity,
              effectiveAt: record.scheduledSeatChange.effectiveAt.toISOString(),
            },
      scheduledPlanChange:
        record.scheduledPlanChange === null
          ? null
          : {
              plan: record.scheduledPlanChange.plan,
              effectiveAt: record.scheduledPlanChange.effectiveAt.toISOString(),
            },
    });
  }
  // #endregion
}

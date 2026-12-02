import {
  eventSchemas as billingEvents,
  QUOTA_THRESHOLD_REACHED_V1,
  QUOTA_THRESHOLD_REACHED_V2,
} from '@cadenway/contracts/events/billing-service';
import type { DatabaseSchema, TransactionScope } from '@cadenway/nest-common/database';
import type { OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';

import type { MonthlyQuotaThresholdReached } from '../../../../domain/events/quotas/monthly-quota-threshold-reached.event.js';
import type { QuotaThresholdReached } from '../../../../domain/events/quotas/quota-threshold-reached.event.js';

const actor = { type: 'system', id: 'billing-service' } as const;

/**
 * Records quota crossings through the messaging kit in the writer's transaction. With
 * `BILLING_QUOTA_THRESHOLD_V2_ENABLED`, a seat or storage crossing appends
 * `quota.threshold-reached.v1` and its `v2` twin in the same transaction: the writer takes both
 * `occurredAt` from the transaction start, so they share it with the `version`, `used` and `limit`
 * and differ only by their `id`. Monthly crossings exist in v2 only.
 */
export class QuotaThresholdOutbox {
  // #region Constructor
  /** Uses the writer that assigns the event identity, timestamp and trace context. */
  public constructor(
    private readonly writer: Pick<OutboxWriter, 'append'>,
    private readonly v2Enabled = false,
  ) {}
  // #endregion

  // #region Methods
  /** Persists the published Billing envelope in the transaction that advanced the quota version. */
  public async append(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
    version: number,
    fact: QuotaThresholdReached,
  ): Promise<void> {
    requireTenant(scope, organizationId);
    const payload = {
      organizationId,
      actor,
      version,
      metric: fact.metric,
      thresholdPercent: fact.thresholdPercent,
      used: fact.used,
      limit: fact.limit,
    };
    await this.writer.append(scope, billingEvents, QUOTA_THRESHOLD_REACHED_V1, payload);
    if (this.v2Enabled) {
      await this.writer.append(scope, billingEvents, QUOTA_THRESHOLD_REACHED_V2, {
        ...payload,
        periodStart: null,
      });
    }
  }

  /** Persists a confirmed monthly crossing, which only `quota.threshold-reached.v2` can carry. */
  public async appendMonthly(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
    version: number,
    fact: MonthlyQuotaThresholdReached,
  ): Promise<void> {
    requireTenant(scope, organizationId);
    await this.writer.append(scope, billingEvents, QUOTA_THRESHOLD_REACHED_V2, {
      organizationId,
      actor,
      version,
      metric: fact.metric,
      thresholdPercent: fact.thresholdPercent,
      used: fact.used,
      limit: fact.limit,
      periodStart: fact.periodStart.toISOString(),
    });
  }
  // #endregion
}

/** Refuses a transaction that is not the organization's own tenant transaction. */
function requireTenant(scope: TransactionScope<DatabaseSchema>, organizationId: string): void {
  if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
    throw new Error('Quota threshold events require the organization transaction.');
  }
}

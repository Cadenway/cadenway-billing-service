import type { SubscriptionRecord } from '../../../domain/value-objects/subscriptions/subscription-record.value-object.js';
import type { BillingEntitlement } from './billing-entitlement.model.js';

/** The committed record of an organization with the entitlement committed alongside it. */
export interface CommittedSubscription {
  // #region Properties
  /** Versioned subscription record; version zero without a paid subscription. */
  readonly record: SubscriptionRecord;

  /** Committed entitlement, or the legacy Free baseline at version zero. */
  readonly entitlement: BillingEntitlement;
  // #endregion
}

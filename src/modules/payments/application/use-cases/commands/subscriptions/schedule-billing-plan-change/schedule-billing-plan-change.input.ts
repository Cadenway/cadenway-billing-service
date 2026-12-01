/** An owner's request to return to Free at the end of the period. */
export interface ScheduleBillingPlanChangeInput {
  // #region Properties
  /** Organization of the verified token. */
  readonly organizationId: string;

  /** Account id of the owner. */
  readonly actorId: string;

  /** Client-chosen idempotency key. */
  readonly idempotencyKey: string;

  /** Record version from `If-Match`. */
  readonly ifMatch: number;

  /** Target plan; only `free` is offered in self-service. */
  readonly plan: 'free';

  /** Verified ready attachment bytes from Billing's usage measurement. */
  readonly storageBytesUsed: number;
  // #endregion
}

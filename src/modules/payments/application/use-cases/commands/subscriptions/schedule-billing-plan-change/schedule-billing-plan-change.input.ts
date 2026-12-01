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

  /**
   * Reads the verified ready attachment bytes from Billing's usage measurement, for a new key
   * only; 
ull when the usage baseline is unavailable.
   */
  readonly readStorageBytesUsed: () => Promise<number | null>;
  // #endregion
}

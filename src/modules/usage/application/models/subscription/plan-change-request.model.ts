/** The scheduled return to Free Usage asks Payments for, with the storage it measured. */
export interface PlanChangeRequest {
  // #region Properties
  /** Organization of the verified token. */
  readonly organizationId: string;

  /** Account id of the owner. */
  readonly actorId: string;

  /** Client-chosen idempotency key. */
  readonly idempotencyKey: string;

  /** Record version from `If-Match`. */
  readonly ifMatch: number;

  /** Target plan. */
  readonly plan: 'free';

  /** Verified ready attachment bytes. */
  readonly storageBytesUsed: number;
  // #endregion
}

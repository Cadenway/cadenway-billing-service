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

  /** Reads the verified ready attachment bytes, for a new key only; 
ull when unavailable. */
  readonly readStorageBytesUsed: () => Promise<number | null>;
  // #endregion
}

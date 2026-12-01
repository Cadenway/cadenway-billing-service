/** An owner request identified by its Billing idempotency scope. */
export interface MutationRequest {
  // #region Properties
  /** Organization of the verified token. */
  readonly organizationId: string;

  /** Account id of the owner acting. */
  readonly actorId: string;

  /** Operation the key belongs to. */
  readonly operation:
    'update-seats' | 'cancel-seat-change' | 'schedule-plan-change' | 'cancel-plan-change';

  /** Client-chosen `Idempotency-Key`; only its digest is stored. */
  readonly idempotencyKey: string;

  /** Canonical form of the request body compared on a replay; only its digest is stored. */
  readonly body: string;

  /** Version of the record the owner changes from (`If-Match`). */
  readonly ifMatch: number;
  // #endregion
}

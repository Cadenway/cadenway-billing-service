/** The idempotency scope of a sales request. */
export interface SalesRequestKey {
  // #region Properties
  /** Organization of the verified token. */
  readonly organizationId: string;

  /** Account id of the owner. */
  readonly actorId: string;

  /** Client-chosen `Idempotency-Key`; only its digest is stored. */
  readonly idempotencyKey: string;

  /** Canonical body compared on a replay; only its digest is stored. */
  readonly body: string;
  // #endregion
}

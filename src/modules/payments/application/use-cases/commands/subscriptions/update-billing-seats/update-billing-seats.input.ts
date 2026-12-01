/** An owner's seat quantity request. */
export interface UpdateBillingSeatsInput {
  // #region Properties
  /** Organization of the verified token. */
  readonly organizationId: string;

  /** Account id of the owner. */
  readonly actorId: string;

  /** Client-chosen idempotency key. */
  readonly idempotencyKey: string;

  /** Record version from `If-Match`. */
  readonly ifMatch: number;

  /** Seats to bill, 1 to 10,000. */
  readonly quantity: number;
  // #endregion
}

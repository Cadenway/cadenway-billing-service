/** An owner's request to cancel the scheduled return to Free. */
export interface CancelBillingPlanChangeInput {
  // #region Properties
  /** Organization of the verified token. */
  readonly organizationId: string;

  /** Account id of the owner. */
  readonly actorId: string;

  /** Client-chosen idempotency key. */
  readonly idempotencyKey: string;

  /** Record version from `If-Match`. */
  readonly ifMatch: number;
  // #endregion
}

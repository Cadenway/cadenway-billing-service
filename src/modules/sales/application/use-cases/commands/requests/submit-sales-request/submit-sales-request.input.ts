/** An owner's Enterprise sales request, every member of the body optional. */
export interface SubmitSalesRequestInput {
  // #region Properties
  /** Organization of the verified token. */
  readonly organizationId: string;

  /** Account id of the owner. */
  readonly actorId: string;

  /** Client-chosen idempotency key. */
  readonly idempotencyKey: string;

  /** Plan asked about. */
  readonly plan: 'enterprise';

  /** Expected number of members. */
  readonly teamSize?: number | undefined;

  /** Free text for the sales team. */
  readonly message?: string | undefined;

  /** Address the sales team answers. */
  readonly contactEmail?: string | undefined;
  // #endregion
}

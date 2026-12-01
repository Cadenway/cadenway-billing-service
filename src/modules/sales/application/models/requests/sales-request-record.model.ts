/** What Billing records for a new sales request and publishes in its restricted event. */
export interface SalesRequestRecord {
  // #region Properties
  /** Plan asked about. */
  readonly plan: 'enterprise';

  /** Expected number of members, when given. */
  readonly teamSize: number | null;

  /** Free text for the sales team, when given. */
  readonly message: string | null;

  /** Address the requester gave to answer. */
  readonly contactEmail: string | null;

  /** Current verified address of the requester's account. */
  readonly requesterEmail: string | null;

  /** Committed plan of the organization. */
  readonly currentPlan: 'free' | 'team';

  /** Seats billed today. */
  readonly seatQuantity: number | null;

  /** Seats in use from Billing's usage measurement. */
  readonly seatsInUse: number;
  // #endregion
}

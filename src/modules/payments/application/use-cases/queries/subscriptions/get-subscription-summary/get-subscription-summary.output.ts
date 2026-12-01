/** The committed plan and billed seats of an organization. */
export interface GetSubscriptionSummaryOutput {
  // #region Properties
  /** Committed plan. */
  readonly plan: 'free' | 'team';

  /** Seats billed today; `null` without a paid subscription. */
  readonly seatQuantity: number | null;
  // #endregion
}

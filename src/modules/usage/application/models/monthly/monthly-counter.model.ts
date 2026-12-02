/** A counter of one metric for one organization and month, with the start of its measurement. */
export interface MonthlyCounter {
  // #region Properties
  /** Units counted in the month from Billing's own records, zero without a record. */
  readonly used: number;

  /** First time this deployment consumed the source events of the metric, null if never. */
  readonly measuredSince: Date | null;
  // #endregion
}

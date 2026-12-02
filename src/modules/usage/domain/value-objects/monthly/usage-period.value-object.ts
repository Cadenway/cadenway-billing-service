/**
 * Calendar month in UTC as the half-open interval `[start, end)` (`BillingUsagePeriod` of
 * `components/billing.yaml`): `start` is midnight UTC on the first day of the month and `end`
 * midnight UTC on the first day of the next month.
 */
export interface UsagePeriod {
  // #region Properties
  /** First instant of the month, included. */
  readonly start: Date;

  /** First instant of the next month, excluded. */
  readonly end: Date;
  // #endregion
}

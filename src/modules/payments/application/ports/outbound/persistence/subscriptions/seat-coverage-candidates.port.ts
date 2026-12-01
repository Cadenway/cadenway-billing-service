/** Lists the Team records the seat coverage pass checks, in bounded system reads. */
export interface SeatCoverageCandidates {
  // #region Properties
  /**
   * Adjustable records whose renewal quantity still waits for the active seats, in organization
   * order after fter.
   */
  readonly renewals: (after: string | null, limit: number) => Promise<readonly string[]>;

  /** Active or trialing Team records in organization order after `after`. */
  readonly page: (after: string | null, limit: number) => Promise<readonly string[]>;
  // #endregion
}

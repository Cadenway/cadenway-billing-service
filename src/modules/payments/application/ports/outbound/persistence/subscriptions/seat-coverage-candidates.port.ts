/** Lists the Team records the seat coverage pass checks, in bounded system reads. */
export interface SeatCoverageCandidates {
  // #region Properties
  /** Records whose renewal quantity still waits for the active seats, oldest first. */
  readonly renewals: (limit: number) => Promise<readonly string[]>;

  /** Active or trialing Team records in organization order after `after`. */
  readonly page: (after: string | null, limit: number) => Promise<readonly string[]>;
  // #endregion
}

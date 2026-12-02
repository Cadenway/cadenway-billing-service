/** What a pending monthly crossing recorded when the counter crossed the threshold. */
export interface MonthlyThresholdCrossing {
  // #region Properties
  /** Start of the metering generation whose counter crossed. */
  readonly generationStart: Date;

  /** The `limited` allowance the crossing was measured against. */
  readonly limit: number;

  /** Quota version of the crossing for the organization and metric. */
  readonly eventVersion: number;
  // #endregion
}

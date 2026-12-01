/** Usage measured by the verified projection. */
export interface GetMeasuredUsageOutput {
  // #region Properties
  /** Active owners, administrators and members. */
  readonly seatsInUse: number;

  /** Verified ready attachment bytes. */
  readonly storageBytesUsed: number;
  // #endregion
}

/**
 * Whether the counter of the month has used up the allowance of one metric. `retryAfterSeconds`
 * is present only when the allowance is exceeded and the caller is told when to retry.
 */
export interface MonthlyAllowanceStatus {
  // #region Properties
  /** `true` when a `limited` allowance is reached; never for `unlimited` or `contract`. */
  readonly exceeded: boolean;

  /** Whole seconds until the end of the month, at least 1, when the API calls are exceeded. */
  readonly retryAfterSeconds?: number;
  // #endregion
}

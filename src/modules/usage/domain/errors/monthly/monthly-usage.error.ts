abstract class DomainError extends Error {}

/** Refusal of a monthly counter change built from an invalid instant or unit count. */
export class MonthlyUsageError extends DomainError {
  // #region Properties
  /** Identifies a monthly counter refusal in error reporting. */
  public override readonly name = 'MonthlyUsageError';
  // #endregion

  // #region Constructor
  /**
   * Retains the reason so the caller can map the refusal without parsing a message.
   * `coverage-unknown` means no measurement start is recorded yet for the metric.
   */
  public constructor(
    public readonly reason: 'invalid-instant' | 'invalid-units' | 'coverage-unknown',
  ) {
    super(`Monthly usage change refused (${reason}).`);
  }
  // #endregion
}

/** Which monthly metrics this deployment is consuming now, from the metering flags. */
export interface MonthlyMetering {
  // #region Properties
  /** `BILLING_API_USAGE_METERING_ENABLED`. */
  readonly apiCalls: boolean;

  /** `BILLING_AUTOMATION_RUN_METERING_ENABLED`. */
  readonly automationRuns: boolean;
  // #endregion
}

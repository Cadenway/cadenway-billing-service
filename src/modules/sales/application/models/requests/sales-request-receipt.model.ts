/** The recorded request answered with `202` (`BillingSalesRequestReceipt`). */
export interface SalesRequestReceipt {
  // #region Properties
  /** Id of the sales request, a UUID v7. */
  readonly id: string;

  /** When Billing recorded the request, ISO 8601. */
  readonly submittedAt: string;
  // #endregion
}

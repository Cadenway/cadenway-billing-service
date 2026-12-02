/** Identifies the verified organization whose monthly allowances are checked. */
export interface GetBillingQuotaStatusInput {
  // #region Properties
  /** Organization obtained from the verified token claim. */
  readonly organizationId: string;
  // #endregion
}

/** The plan whose monthly allowances are requested. */
export interface GetMonthlyAllowancesInput {
  // #region Properties
  /** Current plan of the organization, as Payments commits it or a future Enterprise record. */
  readonly plan: 'free' | 'team' | 'enterprise';
  // #endregion
}

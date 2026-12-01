/** Lists the organizations Billing usage enrolled, in bounded system reads. */
export interface UsageOrganizationRoster {
  // #region Properties
  /** Organizations in id order after `after`, at most `limit`. */
  readonly page: (after: string | null, limit: number) => Promise<readonly string[]>;
  // #endregion
}

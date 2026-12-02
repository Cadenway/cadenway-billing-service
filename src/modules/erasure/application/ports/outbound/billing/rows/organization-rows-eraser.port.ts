/** Erases one batch of the rows one Billing module keeps for a deleted organization. */
export interface OrganizationRowsEraser {
  // #region Properties
  /** Owner of the rows, for the order and the reports. */
  readonly owner: 'payments' | 'usage' | 'sales' | 'platform';

  /**
   * Erases one batch in the organization's context: `more` while rows remain, `done` once none
   * remains, `deferred` when the erasure must wait (an unresolved subscription mutation).
   */
  readonly erase: (organizationId: string) => Promise<'more' | 'done' | 'deferred'>;
  // #endregion
}

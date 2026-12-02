/** What one erasure pass did. */
export interface EraseDeletedOrganizationsOutput {
  // #region Properties
  /** Organizations whose erasure completed in this pass. */
  readonly erased: number;

  /** Organizations whose erasure was deferred or failed and is scheduled again. */
  readonly postponed: number;
  // #endregion
}

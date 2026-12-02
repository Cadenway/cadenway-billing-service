/** The deleted organization whose writers wait for the caller's transaction. */
export interface ExcludeOrganizationWritersInput {
  // #region Properties
  /** Organization of the caller's tenant transaction. */
  readonly organizationId: string;
  // #endregion
}

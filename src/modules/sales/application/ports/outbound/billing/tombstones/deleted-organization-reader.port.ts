/** The tombstones of organizations deleted for good, owned by the Tombstones module. */
export interface DeletedOrganizationReader {
  // #region Properties
  /** Whether the organization is deleted, in the caller's tenant transaction when one is open. */
  readonly isDeleted: (organizationId: string) => Promise<boolean>;
  // #endregion
}

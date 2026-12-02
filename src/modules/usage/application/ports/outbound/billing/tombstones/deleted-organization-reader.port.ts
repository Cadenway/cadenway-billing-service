/**
 * The tombstones of organizations deleted for good, owned by the Tombstones module. Usage drops
 * every later source event of a deleted organization and never recreates its rows
 * (`organization.deleted.v1`, `asyncapi/organization-service.yaml`).
 */
export interface DeletedOrganizationReader {
  // #region Properties
  /**
   * Whether the organization is deleted, checked in the caller's tenant transaction (the kit's
   * receipt transaction for a consumer) under the organization's deletion lock.
   */
  readonly isDeleted: (organizationId: string) => Promise<boolean>;
  // #endregion
}

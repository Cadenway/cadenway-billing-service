/** A deletion for good learned from `organization.deleted.v1` or from the export. */
export interface RecordOrganizationDeletionInput {
  // #region Properties
  /** The deleted organization, the tenant of the current context. */
  readonly organizationId: string;

  /** When organization-service committed the deletion. */
  readonly deletedAt: Date;

  /** Id of `organization.deleted.v1`; `null` for a deletion recovered from the export. */
  readonly eventId: string | null;
  // #endregion
}

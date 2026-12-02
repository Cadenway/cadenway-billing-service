/** One page of organization-service's tombstones (`listDeletedOrganizationsInternal`). */
export interface DeletedOrganizationPage {
  // #region Properties
  /** The deleted organizations of the page, in deletion order. */
  readonly items: readonly {
    readonly organizationId: string;
    readonly deletedAt: Date;
  }[];

  /** Cursor of the next page; `null` ends the tombstones known at the time of the read. */
  readonly nextCursor: string | null;
  // #endregion
}

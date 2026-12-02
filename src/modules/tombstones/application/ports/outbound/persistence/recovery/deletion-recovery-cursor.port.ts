/** Where the recovery of missed deletions stands in organization-service's export. */
export interface DeletionRecoveryCursor {
  // #region Properties
  /** The cursor of the page to read next; `null` reads from the first page. */
  readonly read: () => Promise<string | null>;

  /**
   * Keeps the cursor of the page to read next. `complete` records that the export reached its
   * end; the cursor of the last page is kept, so the next pass reads that page again and finds the
   * deletions committed since.
   */
  readonly save: (cursor: string | null, complete: boolean) => Promise<void>;
  // #endregion
}

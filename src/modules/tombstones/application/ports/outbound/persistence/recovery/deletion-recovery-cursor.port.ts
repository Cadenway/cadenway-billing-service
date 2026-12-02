/** Where the recovery of missed deletions stands in organization-service's export. */
export interface DeletionRecoveryCursor {
  // #region Properties
  /**
   * The cursor of the page to read next (`null` reads from the first page) and when the current
   * scan started from the first page (`null` before the first scan).
   */
  readonly read: () => Promise<{
    readonly cursor: string | null;
    readonly scanStartedAt: Date | null;
  }>;

  /**
   * Keeps the cursor of the page to read next and the start of the current scan. `complete`
   * records that the export reached its end; the cursor of the last page is kept, so the next pass
   * reads that page again and finds the deletions committed since.
   */
  readonly save: (
    cursor: string | null,
    progress: { readonly complete: boolean; readonly scanStartedAt: Date },
  ) => Promise<void>;
  // #endregion
}

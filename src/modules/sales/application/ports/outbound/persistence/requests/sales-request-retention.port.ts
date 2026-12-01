/** System maintenance of sales requests across organizations, in bounded batches. */
export interface SalesRequestRetention {
  // #region Properties
  /** Records when the relay published each request's event; returns how many it recorded. */
  readonly markPublished: (limit: number) => Promise<number>;

  /**
   * Erases the message and both addresses of requests published more than `retentionDays` ago;
   * never touches an unpublished request. Returns how many it erased.
   */
  readonly erase: (retentionDays: number, limit: number) => Promise<number>;
  // #endregion
}

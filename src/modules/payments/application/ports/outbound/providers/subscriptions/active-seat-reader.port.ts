/** Reads the active seats of an organization from Organization (`getBillingActiveSeatCountInternal`). */
export interface ActiveSeatReader {
  // #region Properties
  /** Returns the active owners, administrators and members, or `null` when Organization cannot answer. */
  readonly read: (organizationId: string) => Promise<number | null>;
  // #endregion
}

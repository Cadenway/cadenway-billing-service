/** Reads the requester's verified address from identity-service (`getVerifiedEmailInternal`). */
export interface VerifiedEmailReader {
  // #region Properties
  /**
   * Returns the current verified address, `null` when the account has none (`404
   * user.not-found`); throws when Identity cannot answer.
   */
  readonly read: (userId: string) => Promise<string | null>;
  // #endregion
}

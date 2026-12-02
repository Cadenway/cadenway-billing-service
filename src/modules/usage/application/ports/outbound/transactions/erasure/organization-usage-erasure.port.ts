/** Tenant transactions that erase the Usage rows of a deleted organization in bounded batches. */
export interface OrganizationUsageErasure {
  // #region Properties
  /**
   * Deletes at most `limit` rows of each Usage table of the organization in one transaction,
   * under the organization's usage lock; the organization row goes last. `more` while rows remain.
   */
  readonly eraseBatch: (organizationId: string, limit: number) => Promise<'more' | 'done'>;
  // #endregion
}

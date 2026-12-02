/** Tenant transactions that erase the sales requests of a deleted organization in batches. */
export interface OrganizationSalesErasure {
  // #region Properties
  /**
   * Deletes at most `limit` sales requests and idempotency records of the organization in one
   * transaction. `more` while rows remain.
   */
  readonly eraseBatch: (organizationId: string, limit: number) => Promise<'more' | 'done'>;
  // #endregion
}

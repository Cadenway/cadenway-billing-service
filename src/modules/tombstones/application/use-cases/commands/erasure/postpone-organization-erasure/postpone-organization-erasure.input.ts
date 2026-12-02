/** A deferred or failed erasure attempt of a deleted organization. */
export interface PostponeOrganizationErasureInput {
  // #region Properties
  /** The deleted organization, the tenant of the current context. */
  readonly organizationId: string;

  /** Attempts already counted before this one. */
  readonly attempts: number;
  // #endregion
}

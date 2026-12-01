/** Reads the organization's committed plan, billed seats and measured seats in use. */
export interface OrganizationBillingReader {
  // #region Properties
  /** Returns `null` when the committed state or the usage baseline is unavailable. */
  readonly read: (organizationId: string) => Promise<{
    readonly currentPlan: 'free' | 'team';
    readonly seatQuantity: number | null;
    readonly seatsInUse: number;
  } | null>;
  // #endregion
}

/**
 * The tombstones of deleted organizations. Every write of another Billing module that could
 * recreate rows of an organization checks `isDeleted` in its own tenant transaction: the check
 * takes a shared per-organization lock that `record` takes exclusively, so a writer either commits
 * before the tombstone (and the erasure then removes what it wrote) or sees it.
 */
export interface OrganizationTombstoneStore {
  // #region Properties
  /**
   * Records the tombstone in the current tenant transaction, idempotently: `known` when the
   * organization already has one, whatever its source.
   */
  readonly record: (tombstone: {
    readonly organizationId: string;
    readonly deletedAt: Date;
    readonly eventId: string | null;
  }) => Promise<'recorded' | 'known'>;

  /** Whether the organization of the current tenant transaction is deleted. */
  readonly isDeleted: (organizationId: string) => Promise<boolean>;

  /**
   * Takes the organization's deletion lock exclusively in the current tenant transaction: every
   * guarded writer of the organization waits until that transaction ends.
   */
  readonly excludeWriters: (organizationId: string) => Promise<void>;

  /** Whether a Stripe customer belonged to an organization deleted since, across tenants. */
  readonly isStripeCustomerDeleted: (customerId: string) => Promise<boolean>;

  /**
   * Whether a Checkout, by Billing's client reference or by Stripe session, belonged to an
   * organization deleted since, across tenants.
   */
  readonly isCheckoutDeleted: (checkout: {
    readonly providerKey: string | null;
    readonly sessionId: string | null;
  }) => Promise<boolean>;
  // #endregion
}

import type { BillingEntitlement } from '../../../../models/subscriptions/billing-entitlement.model.js';
import type { DeletedOrganizationReader } from '../../../../ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { GetBillingEntitlementInput } from './get-billing-entitlement.input.js';

/** Reads the effective limits independently of provider availability and measured usage. */
export class GetBillingEntitlement {
  // #region Constructor
  /** Receives the authoritative snapshot reader, the legacy baseline and the tombstones. */
  public constructor(
    private readonly readCommitted: (organizationId: string) => Promise<BillingEntitlement | null>,
    private readonly legacy: BillingEntitlement,
    private readonly tombstones?: Pick<DeletedOrganizationReader, 'isDeleted'>,
  ) {}
  // #endregion

  // #region Methods
  /**
   * Uses version zero only after a successful query returns no committed snapshot.
   *
   * @throws {Error} For an organization deleted for good: Billing can no longer establish its
   * entitlement, so the entitlement, usage and quota status reads answer
   * `503 billing.unavailable` instead of the legacy baseline its erased rows would suggest.
   */
  public async execute(input: GetBillingEntitlementInput): Promise<BillingEntitlement> {
    if ((await this.tombstones?.isDeleted(input.organizationId)) === true) {
      throw new Error('The organization is deleted.');
    }
    return (await this.readCommitted(input.organizationId)) ?? this.legacy;
  }
  // #endregion
}

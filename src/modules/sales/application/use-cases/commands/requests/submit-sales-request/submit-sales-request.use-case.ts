import type { SalesRequestKey } from '../../../../models/requests/sales-request-key.model.js';
import type { SalesRequestResult } from '../../../../models/requests/sales-request-result.model.js';
import type { OrganizationBillingReader } from '../../../../ports/outbound/billing/organizations/organization-billing-reader.port.js';
import type { VerifiedEmailReader } from '../../../../ports/outbound/identity/users/verified-email-reader.port.js';
import type { SalesRequestUnitOfWork } from '../../../../ports/outbound/transactions/requests/sales-request-unit-of-work.port.js';
import type { SubmitSalesRequestInput } from './submit-sales-request.input.js';

/**
 * Records an Enterprise sales request (`submitBillingSalesRequestInternal`): the idempotency
 * record first, then the request of the last 7 days, then the requester's verified address from
 * Identity and the organization's plan and seats outside any transaction, and finally the request
 * with its restricted `sales-request.submitted.v1` outbox event in one tenant transaction.
 */
export class SubmitSalesRequest {
  // #region Constructor
  /** Binds the request store, Identity and the organization's billing state. */
  public constructor(
    private readonly work: SalesRequestUnitOfWork,
    private readonly emails: VerifiedEmailReader,
    private readonly billing: OrganizationBillingReader,
  ) {}
  // #endregion

  // #region Methods
  /** Answers `accepted` for a new or recent request; an unavailable dependency releases the key. */
  public async execute(input: SubmitSalesRequestInput): Promise<SalesRequestResult> {
    const key: SalesRequestKey = {
      organizationId: input.organizationId,
      actorId: input.actorId,
      idempotencyKey: input.idempotencyKey,
      body: JSON.stringify({
        plan: input.plan,
        teamSize: input.teamSize ?? null,
        message: input.message ?? null,
        contactEmail: input.contactEmail ?? null,
      }),
    };
    const started = await this.work.begin(key);
    if (started.status === 'replay') return started.result;
    if (started.status !== 'open') return { status: started.status };
    const { lease } = started;

    try {
      const requesterEmail = await this.emails.read(input.actorId);
      if (requesterEmail === null && input.contactEmail === undefined) {
        const refused: SalesRequestResult = { status: 'contact-email-required' };
        await this.work.refuse(key, lease, refused);
        return refused;
      }
      const billing = await this.billing.read(input.organizationId);
      if (billing === null) {
        await this.work.release(key, lease);
        return { status: 'unavailable' };
      }
      const receipt = await this.work.record(key, lease, {
        plan: input.plan,
        teamSize: input.teamSize ?? null,
        message: input.message ?? null,
        contactEmail: input.contactEmail ?? null,
        requesterEmail,
        ...billing,
      });
      return { status: 'accepted', receipt };
    } catch {
      await this.work.release(key, lease).catch(() => undefined);
      return { status: 'unavailable' };
    }
  }
  // #endregion
}

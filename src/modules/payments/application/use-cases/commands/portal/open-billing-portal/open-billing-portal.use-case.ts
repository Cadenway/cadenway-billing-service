import type { StripeBindingReader } from '../../../../ports/outbound/persistence/subscriptions/stripe-binding-reader.port.js';
import type { BillingPortalProvider } from '../../../../ports/outbound/providers/portal/billing-portal-provider.port.js';
import type { OpenBillingPortalInput } from './open-billing-portal.input.js';
import type { OpenBillingPortalOutput } from './open-billing-portal.output.js';

/**
 * Opens the Stripe Billing Portal for the organization's bound customer
 * (`openBillingPortalInternal`). The return URL is always the configured web application origin
 * followed by a validated path, never an origin from the request. Nothing is stored or replayed.
 */
export class OpenBillingPortal {
  // #region Constructor
  /** Binds the customer binding, Stripe and the configured web destinations. */
  public constructor(
    private readonly bindings: StripeBindingReader,
    private readonly portal: BillingPortalProvider,
    private readonly web: { readonly origin: string; readonly billingPath: string },
  ) {}
  // #endregion

  // #region Methods
  /** Answers `customer-missing` for an organization that never started a paid subscription. */
  public async execute(input: OpenBillingPortalInput): Promise<OpenBillingPortalOutput> {
    const bound = await this.bindings.read(input.organizationId);
    if (bound === null) return { status: 'customer-missing' };
    const returnUrl = new URL(input.returnPath ?? this.web.billingPath, this.web.origin);
    if (returnUrl.origin !== this.web.origin) {
      throw new Error('The portal return path left the configured web origin.');
    }
    const url = await this.portal.open({
      customerId: bound.binding.customerId,
      returnUrl: returnUrl.href,
      flow: input.flow,
    });
    return { status: 'ready', url };
  }
  // #endregion
}

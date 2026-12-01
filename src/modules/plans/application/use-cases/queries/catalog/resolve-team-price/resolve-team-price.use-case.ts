import type { TeamPriceSettings } from '../../../../models/catalog/team-price-settings.model.js';
import type { PlanPriceReader } from '../../../../ports/outbound/providers/catalog/plan-price-reader.port.js';
import { readTeamPriceOffers } from '../../../../services/catalog/read-team-price-offers.service.js';
import type { ResolveTeamPriceInput } from './resolve-team-price.input.js';
import type { ResolveTeamPriceOutput } from './resolve-team-price.output.js';

/**
 * Finds the active Team price Checkout uses for an interval, among the prices the catalog lists
 * (`startBillingCheckoutInternal`). Returns `null` without an active price for that interval and
 * throws when Stripe cannot establish the configured prices.
 */
export class ResolveTeamPrice {
  // #region Constructor
  /** Receives the Stripe Price reader and the configured Team prices. */
  public constructor(
    private readonly prices: PlanPriceReader,
    private readonly settings: TeamPriceSettings,
  ) {}
  // #endregion

  // #region Methods
  /** Uses the configured Checkout price when no interval is named. */
  public async execute(input: ResolveTeamPriceInput): Promise<ResolveTeamPriceOutput | null> {
    const offers = await readTeamPriceOffers(this.prices, this.settings);
    const offer =
      input.interval === undefined
        ? offers.find((candidate) => candidate.checkoutDefault)
        : offers.find((candidate) => candidate.price.interval === input.interval);
    return offer === undefined ? null : { priceId: offer.priceId, interval: offer.price.interval };
  }
  // #endregion
}

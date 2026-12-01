import type { TeamPriceOffer } from '../../models/catalog/team-price-offer.model.js';
import type { TeamPriceSettings } from '../../models/catalog/team-price-settings.model.js';
import type { PlanPriceReader } from '../../ports/outbound/providers/catalog/plan-price-reader.port.js';

const intervalOrder = { month: 0, year: 1 } as const;

/**
 * Reads every configured Team price and keeps one active price per interval, monthly first. When
 * two active prices share an interval, the configured Checkout price wins, then the first
 * configured one. Throws when Stripe cannot establish a configured price.
 */
export async function readTeamPriceOffers(
  reader: PlanPriceReader,
  settings: TeamPriceSettings,
): Promise<readonly TeamPriceOffer[]> {
  const ids = [...new Set(settings.offeredPriceIds)];
  const prices = await Promise.all(ids.map((priceId) => reader.read(priceId)));
  const byInterval = new Map<'month' | 'year', TeamPriceOffer>();
  ids.forEach((priceId, index) => {
    const price = prices[index];
    if (price === null || price === undefined) return;
    const offer: TeamPriceOffer = {
      priceId,
      price,
      checkoutDefault: priceId === settings.checkoutPriceId,
    };
    const existing = byInterval.get(price.interval);
    if (existing === undefined || (offer.checkoutDefault && !existing.checkoutDefault)) {
      byInterval.set(price.interval, offer);
    }
  });
  return [...byInterval.values()].sort(
    (left, right) => intervalOrder[left.price.interval] - intervalOrder[right.price.interval],
  );
}

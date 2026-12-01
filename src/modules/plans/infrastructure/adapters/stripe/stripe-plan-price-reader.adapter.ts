import { assertNoActiveTransaction } from '@cadenway/nest-common/database';
import Stripe from 'stripe';
import { z } from 'zod';

import type { PlanPrice } from '../../../application/models/catalog/plan-price.model.js';
import type { PlanPriceReader } from '../../../application/ports/outbound/providers/catalog/plan-price-reader.port.js';

const requestTimeoutMs = 5_000;
const freshMs = 5 * 60 * 1_000;
const staleMs = 60 * 60 * 1_000;
const priceIdPattern = /^price_[A-Za-z0-9_]{1,249}$/u;

const stripePrice = z.object({
  object: z.literal('price'),
  id: z.string().regex(priceIdPattern),
  active: z.boolean(),
  livemode: z.boolean(),
  type: z.string(),
  billing_scheme: z.string(),
  currency: z.string().regex(/^[a-z]{3}$/u),
  unit_amount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER).nullable(),
  tax_behavior: z.enum(['exclusive', 'inclusive', 'unspecified']).nullable().optional(),
  recurring: z
    .object({
      interval: z.string(),
      interval_count: z.number().int(),
      usage_type: z.string(),
    })
    .nullable(),
});

interface CachedPrice {
  // #region Properties
  /** Price read from Stripe, or `null` when it is not offerable. */
  readonly value: PlanPrice | null;

  /** `performance.now()` of the read. */
  readonly readAt: number;
  // #endregion
}

/**
 * Reads Stripe Prices with Billing's key and the SDK's pinned API version. A successful read is
 * reused for five minutes, the browser cache of the catalog; when Stripe cannot answer, a value
 * read within the last hour is served instead ("Billing may serve recently read prices").
 */
export function createStripePlanPriceReader(
  apiKey: string,
  liveMode: boolean,
  now: () => number = () => performance.now(),
): PlanPriceReader {
  const stripe = new Stripe(apiKey, {
    timeout: requestTimeoutMs,
    maxNetworkRetries: 0,
    telemetry: false,
  });
  const cache = new Map<string, CachedPrice>();
  return {
    async read(priceId) {
      assertNoActiveTransaction();
      if (!priceIdPattern.test(priceId)) throw unavailable();
      const cached = cache.get(priceId);
      if (cached !== undefined && now() - cached.readAt < freshMs) return cached.value;
      try {
        const value = decodePrice(await stripe.prices.retrieve(priceId), priceId, liveMode);
        cache.set(priceId, { value, readAt: now() });
        return value;
      } catch {
        // Stripe errors can carry request headers and provider response data.
        if (cached !== undefined && now() - cached.readAt < staleMs) return cached.value;
        throw unavailable();
      }
    },
  };
}

function decodePrice(response: unknown, priceId: string, liveMode: boolean): PlanPrice | null {
  const decoded = stripePrice.safeParse(response);
  if (!decoded.success || decoded.data.id !== priceId || decoded.data.livemode !== liveMode) {
    throw unavailable();
  }
  const price = decoded.data;
  const interval = price.recurring?.interval;
  if (
    !price.active ||
    price.type !== 'recurring' ||
    price.billing_scheme !== 'per_unit' ||
    price.unit_amount === null ||
    price.recurring?.usage_type !== 'licensed' ||
    price.recurring.interval_count !== 1 ||
    (interval !== 'month' && interval !== 'year')
  ) {
    return null;
  }
  return {
    interval,
    unitAmountMinorUnits: price.unit_amount,
    currency: price.currency.toUpperCase(),
    taxBehavior: price.tax_behavior ?? 'unspecified',
  };
}

function unavailable(): Error {
  return new Error('The configured Stripe price is unavailable.');
}

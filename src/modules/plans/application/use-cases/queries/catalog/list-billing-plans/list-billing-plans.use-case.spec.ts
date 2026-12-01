import { ListBillingPlansInternalResponse } from '@cadenway/contracts/validators/internal/billing-service';
import { describe, expect, it, vi } from 'vitest';

import type { PlanPrice } from '../../../../models/catalog/plan-price.model.js';
import type { PlanPriceReader } from '../../../../ports/outbound/providers/catalog/plan-price-reader.port.js';
import { ResolveTeamPrice } from '../resolve-team-price/resolve-team-price.use-case.js';
import { ListBillingPlans } from './list-billing-plans.use-case.js';

const monthly: PlanPrice = {
  interval: 'month',
  unitAmountMinorUnits: 600,
  currency: 'EUR',
  taxBehavior: 'exclusive',
};
const yearly: PlanPrice = {
  interval: 'year',
  unitAmountMinorUnits: 6000,
  currency: 'EUR',
  taxBehavior: 'exclusive',
};

function reader(prices: Readonly<Record<string, PlanPrice | null>>): PlanPriceReader {
  return { read: vi.fn((priceId: string) => Promise.resolve(prices[priceId] ?? null)) };
}

describe('ListBillingPlans', () => {
  it('lists the Atelier Nord catalog of the contract with both Team prices', async () => {
    const plans = new ListBillingPlans(
      reader({ price_team_month: monthly, price_team_year: yearly }),
      {
        offeredPriceIds: ['price_team_month', 'price_team_year'],
        checkoutPriceId: 'price_team_year',
      },
    );

    const catalog = await plans.execute();

    expect(ListBillingPlansInternalResponse.parse(catalog)).toEqual({
      plans: [
        {
          plan: 'free',
          availability: 'included',
          limits: {
            seatLimit: 10,
            storageByteLimit: 5_000_000_000,
            apiCallsPerMonth: 10_000,
            automationRunsPerMonth: null,
            auditLogRetentionDays: 90,
          },
          features: ['social-sign-in', 'all-views-and-documents'],
          prices: [],
          defaultCheckoutInterval: null,
        },
        {
          plan: 'team',
          availability: 'self-service',
          limits: {
            seatLimit: null,
            storageByteLimit: 100_000_000_000,
            apiCallsPerMonth: 500_000,
            automationRunsPerMonth: 10_000,
            auditLogRetentionDays: 365,
          },
          features: [
            'on-demand-seats',
            'unlimited-members',
            'enforceable-two-step-verification',
            'oidc-sso',
            'space-roles',
            'email-support',
          ],
          prices: [
            { ...monthly, monthlyUnitAmountMinorUnits: 600 },
            { ...yearly, monthlyUnitAmountMinorUnits: 500 },
          ],
          defaultCheckoutInterval: 'year',
        },
        {
          plan: 'enterprise',
          availability: 'contact-sales',
          limits: {
            seatLimit: null,
            storageByteLimit: 1_000_000_000_000,
            apiCallsPerMonth: null,
            automationRunsPerMonth: null,
            auditLogRetentionDays: null,
          },
          features: [
            'saml-sso',
            'scim-provisioning',
            'unlimited-audit-log',
            'siem-export',
            'uptime-sla',
            'migration-assistance',
            'priority-support',
          ],
          prices: [],
          defaultCheckoutInterval: null,
        },
      ],
    });
  });

  it('omits an inactive price and has no Checkout interval without its price', async () => {
    const plans = new ListBillingPlans(reader({ price_team_month: monthly }), {
      offeredPriceIds: ['price_team_month', 'price_team_year'],
      checkoutPriceId: 'price_team_year',
    });

    const team = (await plans.execute()).plans[1];

    expect(team?.prices).toEqual([{ ...monthly, monthlyUnitAmountMinorUnits: 600 }]);
    expect(team?.defaultCheckoutInterval).toBeNull();
  });

  it('keeps the Checkout price when two offered prices share an interval', async () => {
    const resolve = new ResolveTeamPrice(
      reader({
        price_old_year: { ...yearly, unitAmountMinorUnits: 7200 },
        price_team_year: yearly,
      }),
      {
        offeredPriceIds: ['price_old_year', 'price_team_year'],
        checkoutPriceId: 'price_team_year',
      },
    );

    await expect(resolve.execute({ interval: 'year' })).resolves.toEqual({
      priceId: 'price_team_year',
      interval: 'year',
    });
    await expect(resolve.execute({})).resolves.toEqual({
      priceId: 'price_team_year',
      interval: 'year',
    });
    await expect(resolve.execute({ interval: 'month' })).resolves.toBeNull();
  });

  it('fails when Stripe cannot establish a configured price', async () => {
    const plans = new ListBillingPlans(
      { read: () => Promise.reject(new Error('unavailable')) },
      { offeredPriceIds: ['price_team_year'], checkoutPriceId: undefined },
    );

    await expect(plans.execute()).rejects.toThrow();
  });
});

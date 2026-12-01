import type { InternalHttpClient } from '@cadenway/nest-common';
import { assertNoActiveTransaction } from '@cadenway/nest-common/database';

import type { CheckoutProviderRequest } from '../../../application/models/checkout/checkout-provider-request.model.js';
import type { BillingEntitlement } from '../../../application/models/subscriptions/billing-entitlement.model.js';
import type { CheckoutAuthority } from '../../../application/ports/outbound/providers/checkout/checkout-authority.port.js';
import {
  effectiveTeamSeatLimit,
  teamStorageByteLimit,
} from '../../../domain/policies/subscriptions/stripe-subscription.policy.js';
import { createOrganizationActiveSeatReader } from '../organization/organization-active-seat-reader.adapter.js';

type CheckoutSettings = Pick<CheckoutProviderRequest, 'successUrl' | 'cancelUrl'> & {
  readonly freeSeatLimit: number;
  /**
   * Seat limits of every Free allowance Billing commits; settlement keeps such a limit when the
   * Team purchase is smaller, so it never refuses a migrated Free organization.
   */
  readonly acceptedFreeSeats?: readonly number[];
};

/** Prepares Checkout from one complete Organization snapshot and Billing's committed limits. */
export function createOrganizationCheckoutAuthority(
  client: Pick<InternalHttpClient, 'fetch'>,
  readEntitlement: (organizationId: string) => Promise<BillingEntitlement>,
  settings: CheckoutSettings,
): CheckoutAuthority {
  const seats = createOrganizationActiveSeatReader(client);
  return {
    async prepare(organizationId, providerKey, priceId): Promise<CheckoutProviderRequest | null> {
      assertNoActiveTransaction();
      const entitlement = await readEntitlement(organizationId);
      if (entitlement.plan !== 'free' || entitlement.storageByteLimit > teamStorageByteLimit) {
        return null;
      }

      const quantity = await seats.read(organizationId);
      if (
        quantity === null ||
        quantity < 1 ||
        (effectiveTeamSeatLimit(quantity, settings.freeSeatLimit) < entitlement.seatLimit &&
          !(settings.acceptedFreeSeats ?? []).includes(entitlement.seatLimit))
      ) {
        return null;
      }
      const { successUrl, cancelUrl } = settings;
      return { organizationId, providerKey, quantity, priceId, successUrl, cancelUrl };
    },
  };
}

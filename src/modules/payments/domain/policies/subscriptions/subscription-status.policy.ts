import type { SubscriptionRecord } from '../../value-objects/subscriptions/subscription-record.value-object.js';

const statuses: Readonly<Record<string, SubscriptionRecord['status']>> = {
  active: 'active',
  trialing: 'trialing',
  past_due: 'past-due',
  unpaid: 'unpaid',
  paused: 'paused',
  incomplete: 'incomplete',
};

/**
 * Maps a Stripe subscription status to `BillingSubscriptionStatus`; `null` for a status the
 * record cannot hold (`canceled`, `incomplete_expired` or a later value).
 */
export function contractStatus(stripeStatus: string): SubscriptionRecord['status'] | null {
  return Object.hasOwn(statuses, stripeStatus) ? (statuses[stripeStatus] ?? null) : null;
}

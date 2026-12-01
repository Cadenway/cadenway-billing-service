import type { SubscriptionMutation } from './subscription-mutation.value-object.js';

/** What an owner request does to the subscription before any Stripe call. */
export type MutationDecision =
  | {
      readonly kind: 'refuse';
      readonly code:
        | 'seats-not-adjustable'
        | 'seats-below-usage'
        | 'plan-change-unavailable'
        | 'usage-exceeds-plan';
      readonly details?: Readonly<Record<string, number>>;
    }
  | { readonly kind: 'unchanged' }
  | { readonly kind: 'mutate'; readonly mutation: SubscriptionMutation };

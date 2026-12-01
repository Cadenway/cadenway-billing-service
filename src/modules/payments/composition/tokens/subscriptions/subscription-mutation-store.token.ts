/** Injection token of the subscription mutation reservations, `null` without Stripe settlement. */
export const SUBSCRIPTION_MUTATION_STORE: unique symbol = Symbol(
  'billing.payments.subscription-mutation-store',
);

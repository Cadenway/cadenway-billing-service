/** Injection token of the shared subscription mutation protocol, `null` without Stripe settlement. */
export const SUBSCRIPTION_MUTATION_RUNNER: unique symbol = Symbol(
  'billing.payments.subscription-mutation-runner',
);

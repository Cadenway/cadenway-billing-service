/** Injection token of the record backfill from Stripe, `null` without Stripe settlement. */
export const SUBSCRIPTION_RECORD_BACKFILL: unique symbol = Symbol(
  'billing.payments.subscription-record-backfill',
);

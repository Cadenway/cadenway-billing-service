/**
 * The subscription details Payments commits and reads from Stripe, without the seats in use. The
 * other members (plan, status, price, period, scheduled changes, Stripe parts and `partial`) pass
 * through as Payments returns them; the controller validates the whole `BillingSubscriptionDetails`
 * against the contract.
 */
export type SubscriptionDetails = Readonly<Record<string, unknown>> & {
  readonly version: number;
  readonly seats: { readonly limit: number; readonly quantity: number | null };
};

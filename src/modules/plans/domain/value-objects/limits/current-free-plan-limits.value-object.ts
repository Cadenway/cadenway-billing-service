/**
 * Included seats and storage bytes of the Free plan today ("Jusqu'à 10 membres", "5 Go de
 * stockage"): `BillingPlanLimits` of `components/billing-plans.yaml` and `subscription.changed.v1`
 * of the billing events (contracts 0.52.0). Billing commits them once Organization and Storage
 * accept them (`BILLING_NEW_FREE_LIMITS_ENABLED`); `FREE_PLAN_LIMITS` stays the version-zero
 * baseline.
 */
export const CURRENT_FREE_PLAN_LIMITS = Object.freeze({ seats: 10, storageBytes: 5_000_000_000 });

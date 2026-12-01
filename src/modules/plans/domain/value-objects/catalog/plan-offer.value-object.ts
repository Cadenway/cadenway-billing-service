/**
 * A plan as Organisation › Facturation and the Tarifs section of the public site list it.
 * `null` limits publish no number: Team seats are bought on demand and Enterprise allowances are
 * set by contract (`components/billing-plans.yaml`, `BillingPlanLimits`).
 */
export interface PlanOffer {
  // #region Properties
  /** Stable plan identifier. */
  readonly plan: 'free' | 'team' | 'enterprise';

  /** How an organization obtains the plan. */
  readonly availability: 'included' | 'self-service' | 'contact-sales';

  /** Published allowances, the more favorable value where the two mockup screens differ. */
  readonly limits: {
    readonly seatLimit: number | null;
    readonly storageByteLimit: number | null;
    readonly apiCallsPerMonth: number | null;
    readonly automationRunsPerMonth: number | null;
    readonly auditLogRetentionDays: number | null;
  };

  /** Feature keys of the plan card, in display order; each plan lists only its own. */
  readonly features: readonly string[];
  // #endregion
}

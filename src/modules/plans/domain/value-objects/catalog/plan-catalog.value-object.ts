import type { PlanOffer } from './plan-offer.value-object.js';

/**
 * The plans from the smallest to the largest, with the published limits and features of the
 * `AtelierNordCatalog` example of `components/billing-plans.yaml` (contracts 0.52.0): Free
 * includes ten seats and 5 GB ("Jusqu'à 10 membres", "5 Go de stockage"), Team 100 GB and
 * Enterprise 1 TB. Billing enforces only seats and storage, through the committed entitlement.
 */
export const PLAN_CATALOG: readonly PlanOffer[] = Object.freeze([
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
  },
]);

import type { PendingErasure } from '../../../../models/erasure/pending-erasure.model.js';

/** Progress of the erasure of deleted organizations, kept on their tombstones. */
export interface OrganizationErasureLedger {
  // #region Properties
  /** Lists due erasures across organizations, oldest due first. */
  readonly listPending: (limit: number) => Promise<readonly PendingErasure[]>;

  /**
   * Keeps the Stripe customer and the Checkouts of the organization for the deliveries after the
   * erasure; references already kept stay as they are.
   */
  readonly recordStripeReferences: (
    organizationId: string,
    references: {
      readonly customerId: string | null;
      readonly checkouts: readonly {
        readonly providerKey: string;
        readonly sessionId: string | null;
      }[];
    },
  ) => Promise<void>;

  /** Marks the erasure of the organization complete. */
  readonly complete: (organizationId: string) => Promise<void>;

  /** Counts a deferred or failed attempt and sets the next one after `delayMs`. */
  readonly postpone: (organizationId: string, attempts: number, delayMs: number) => Promise<void>;
  // #endregion
}

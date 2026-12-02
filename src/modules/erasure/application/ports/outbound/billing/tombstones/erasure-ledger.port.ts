import type { ErasureCandidate } from '../../../../models/erasure/erasure-candidate.model.js';

/** The erasure progress the Tombstones module keeps on each tombstone. */
export interface ErasureLedger {
  // #region Properties
  /** Lists due erasures across organizations, oldest due first. */
  readonly listPending: (limit: number) => Promise<readonly ErasureCandidate[]>;

  /** Keeps the Stripe customer and the Checkouts of the organization, in its context. */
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

  /** Marks the erasure of the organization complete, in its context. */
  readonly complete: (organizationId: string) => Promise<void>;

  /** Counts a deferred or failed attempt and schedules the next one, in its context. */
  readonly postpone: (organizationId: string, attempts: number) => Promise<void>;
  // #endregion
}

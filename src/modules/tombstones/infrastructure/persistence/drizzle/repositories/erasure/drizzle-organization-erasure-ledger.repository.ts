import type {
  DatabaseSchema,
  SystemTransactionRunner,
  TenantTransactionRunner,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { PendingErasure } from '../../../../../application/models/erasure/pending-erasure.model.js';
import type { OrganizationErasureLedger } from '../../../../../application/ports/outbound/persistence/erasure/organization-erasure-ledger.port.js';

const pendingRow = z.object({
  organization_id: z.uuid(),
  erasure_key: z.uuid(),
  erasure_attempts: z.coerce.number().int().nonnegative(),
});

/**
 * Erasure progress on `organization_tombstones`: the due list in a read-only system transaction
 * (by the partial index of pending erasures), every update in the organization's tenant
 * transaction.
 */
export class DrizzleOrganizationErasureLedger implements OrganizationErasureLedger {
  // #region Constructor
  /** Receives the tenant and system runners. */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly system: SystemTransactionRunner<DatabaseSchema>,
  ) {}
  // #endregion

  // #region Methods
  /** Lists due erasures, oldest due first. */
  public listPending(limit: number): Promise<readonly PendingErasure[]> {
    return this.system.run(
      async (scope) => {
        const result = await scope.client.query(
          `select organization_id, erasure_key, erasure_attempts from organization_tombstones
           where erased_at is null and next_erasure_at <= clock_timestamp()
           order by next_erasure_at, organization_id
           limit $1`,
          [limit],
        );
        return z
          .array(pendingRow)
          .parse(result.rows)
          .map((row) => ({
            organizationId: row.organization_id,
            erasureKey: row.erasure_key,
            attempts: row.erasure_attempts,
          }));
      },
      { readOnly: true },
    );
  }

  /**
   * Keeps the first customer recorded and every Checkout, adding a session learned later; a
   * repeated call changes nothing.
   */
  public recordStripeReferences(
    organizationId: string,
    references: Parameters<OrganizationErasureLedger['recordStripeReferences']>[1],
  ): Promise<void> {
    return this.tenant.run(async (scope) => {
      if (references.customerId !== null) {
        await scope.client.query(
          `update organization_tombstones
           set stripe_customer_id = coalesce(stripe_customer_id, $2), updated_at = clock_timestamp()
           where organization_id = $1`,
          [organizationId, references.customerId],
        );
      }
      if (references.checkouts.length === 0) return;
      await scope.client.query(
        `insert into organization_tombstone_checkouts (organization_id, provider_key, session_id)
         select $1, checkout.provider_key, checkout.session_id
         from unnest($2::text[], $3::text[]) as checkout(provider_key, session_id)
         on conflict (provider_key) do update
         set session_id = coalesce(organization_tombstone_checkouts.session_id, excluded.session_id)
         where organization_tombstone_checkouts.organization_id = excluded.organization_id`,
        [
          organizationId,
          references.checkouts.map((checkout) => checkout.providerKey),
          references.checkouts.map((checkout) => checkout.sessionId),
        ],
      );
    });
  }

  /** Marks the erasure complete once. */
  public complete(organizationId: string): Promise<void> {
    return this.tenant.run(async (scope) => {
      await scope.client.query(
        `update organization_tombstones
         set erased_at = coalesce(erased_at, clock_timestamp()), updated_at = clock_timestamp()
         where organization_id = $1`,
        [organizationId],
      );
    });
  }

  /** Records the attempts and the next due time of a pending erasure. */
  public postpone(organizationId: string, attempts: number, delayMs: number): Promise<void> {
    return this.tenant.run(async (scope) => {
      await scope.client.query(
        `update organization_tombstones
         set erasure_attempts = least($2::integer, 1000000),
             next_erasure_at = clock_timestamp() + make_interval(secs => $3::double precision / 1000),
             updated_at = clock_timestamp()
         where organization_id = $1 and erased_at is null`,
        [organizationId, attempts, delayMs],
      );
    });
  }
  // #endregion
}

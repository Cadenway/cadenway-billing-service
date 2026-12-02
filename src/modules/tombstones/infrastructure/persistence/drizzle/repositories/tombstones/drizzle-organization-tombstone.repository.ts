import type {
  DatabaseSchema,
  SystemTransactionRunner,
  TenantTransactionRunner,
  TransactionScope,
} from '@cadenway/nest-common/database';

import type { OrganizationTombstoneStore } from '../../../../../application/ports/outbound/persistence/tombstones/organization-tombstone-store.port.js';

/**
 * Advisory lock of an organization's deletion: `record` takes it exclusively in the transaction
 * that writes the tombstone, every guarded writer takes it shared with its check. Both end with
 * their transaction.
 */
function lockKey(organizationId: string): string {
  return `billing.organization-deletion:${organizationId.toLowerCase()}`;
}

/** Refuses an explicit organization different from the tenant transaction. */
function assertTenant(scope: TransactionScope<DatabaseSchema>, organizationId: string): void {
  if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
    throw new Error('The organization tombstone does not match the tenant scope.');
  }
}

/**
 * Tombstones in `organization_tombstones`. `record` and `isDeleted` join the caller's tenant
 * transaction when one is open (the kit's receipt transaction of a consumer, or the unit of work
 * of a guarded writer), so the lock and the check hold until that transaction ends.
 */
export class DrizzleOrganizationTombstoneRepository implements OrganizationTombstoneStore {
  // #region Constructor
  /** Receives the tenant runner and the system runner of the customer lookup. */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly system: SystemTransactionRunner<DatabaseSchema>,
  ) {}
  // #endregion

  // #region Methods
  /** Inserts the tombstone once, under the exclusive deletion lock of the organization. */
  public record(
    tombstone: Parameters<OrganizationTombstoneStore['record']>[0],
  ): Promise<'recorded' | 'known'> {
    return this.tenant.run(async (scope) => {
      assertTenant(scope, tombstone.organizationId);
      await scope.client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
        lockKey(tombstone.organizationId),
      ]);
      const inserted = await scope.client.query(
        `insert into organization_tombstones
           (organization_id, deleted_at, source, event_id, erasure_key)
         values ($1, $2, $3, $4::uuid, coalesce($4::uuid, uuidv7()))
         on conflict (organization_id) do nothing
         returning organization_id`,
        [
          tombstone.organizationId,
          tombstone.deletedAt,
          tombstone.eventId === null ? 'recovery' : 'event',
          tombstone.eventId,
        ],
      );
      return inserted.rows.length === 1 ? 'recorded' : 'known';
    });
  }

  /** Checks the tombstone under the shared deletion lock of the organization. */
  public isDeleted(organizationId: string): Promise<boolean> {
    return this.tenant.run(async (scope) => {
      assertTenant(scope, organizationId);
      await scope.client.query('select pg_advisory_xact_lock_shared(hashtextextended($1, 0))', [
        lockKey(organizationId),
      ]);
      const found = await scope.client.query(
        'select 1 from organization_tombstones where organization_id = $1 limit 1',
        [organizationId],
      );
      return found.rows.length === 1;
    });
  }

  /** Takes the exclusive deletion lock of the organization in the joined tenant transaction. */
  public excludeWriters(organizationId: string): Promise<void> {
    return this.tenant.run(async (scope) => {
      assertTenant(scope, organizationId);
      await scope.client.query('select pg_advisory_xact_lock(hashtextextended($1, 0))', [
        lockKey(organizationId),
      ]);
    });
  }

  /** Looks the customer up across tenants, read-only. */
  public isStripeCustomerDeleted(customerId: string): Promise<boolean> {
    return this.system.run(
      async (scope) => {
        const found = await scope.client.query(
          'select 1 from organization_tombstones where stripe_customer_id = $1 limit 1',
          [customerId],
        );
        return found.rows.length === 1;
      },
      { readOnly: true },
    );
  }

  /** Looks the Checkout up by client reference or session across tenants, read-only. */
  public isCheckoutDeleted(
    checkout: Parameters<OrganizationTombstoneStore['isCheckoutDeleted']>[0],
  ): Promise<boolean> {
    if (checkout.providerKey === null && checkout.sessionId === null) {
      return Promise.resolve(false);
    }
    return this.system.run(
      async (scope) => {
        const found = await scope.client.query(
          `select 1 from organization_tombstone_checkouts
           where provider_key = $1 or session_id = $2 limit 1`,
          [checkout.providerKey, checkout.sessionId],
        );
        return found.rows.length === 1;
      },
      { readOnly: true },
    );
  }
  // #endregion
}

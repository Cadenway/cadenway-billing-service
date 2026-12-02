import { createHash } from 'node:crypto';

import {
  assertNoActiveTransaction,
  type DatabaseSchema,
  type SystemTransactionRunner,
  type TenantTransactionRunner,
  type TransactionScope,
} from '@cadenway/nest-common/database';
import { z } from 'zod';

import type { BillingEntitlement } from '../../../../../application/models/subscriptions/billing-entitlement.model.js';
import type { CommittedSubscription } from '../../../../../application/models/subscriptions/committed-subscription.model.js';
import type { MutationClaim } from '../../../../../application/models/subscriptions/mutation-claim.model.js';
import type { MutationRequest } from '../../../../../application/models/subscriptions/mutation-request.model.js';
import type { MutationReservation } from '../../../../../application/models/subscriptions/mutation-reservation.model.js';
import type { MutationResponse } from '../../../../../application/models/subscriptions/mutation-response.model.js';
import type { DeletedOrganizationReader } from '../../../../../application/ports/outbound/billing/tombstones/deleted-organization-reader.port.js';
import type { SubscriptionMutationUnitOfWork } from '../../../../../application/ports/outbound/transactions/subscriptions/subscription-mutation-unit-of-work.port.js';
import type { RecordSync } from '../../../../../domain/policies/subscriptions/subscription-record-sync.policy.js';
import { effectiveTeamSeatLimit } from '../../../../../domain/policies/subscriptions/stripe-subscription.policy.js';
import type { SubscriptionRecordOutbox } from '../../../../messaging/outbox/subscriptions/subscription-record-outbox.adapter.js';
import { toSubscriptionMutation } from '../../mappers/subscriptions/subscription-mutation.mapper.js';
import { lockBillingEntitlement } from './lock-billing-entitlement.transaction.js';
import type { StripeEntitlementFence } from './stripe-entitlement-fence.transaction.js';
import {
  lockSubscription,
  writeEntitlementSnapshot,
  writeSubscriptionRecord,
  type LockedSubscription,
} from './subscription-record.transaction.js';

/**
 * Lease of a reservation. Every Stripe call made under it uses a 30-second client timeout and
 * none starts with less than 35 seconds left, so no call of a former holder is in flight when a
 * recoverer claims the expired reservation.
 */
const leaseInterval = '3 minutes';

const responseSchema: z.ZodType<MutationResponse> = z.union([
  z.object({
    kind: z.literal('ok'),
    status: z.union([z.literal(200), z.literal(202), z.literal(204)]),
    version: z.number().int().nonnegative(),
    body: z.unknown(),
  }),
  z.object({
    kind: z.literal('problem'),
    status: z.union([z.literal(409), z.literal(503)]),
    code: z.string(),
    details: z.record(z.string(), z.number()).optional(),
  }),
]);

const requestRow = z.object({
  id: z.uuid(),
  body_digest: z.string(),
  status: z.enum(['pending', 'completed', 'failed']),
  response_body: z.unknown(),
  live: z.boolean(),
});

type RequestRow = z.output<typeof requestRow>;

/** Hex SHA-256 of a UTF-8 string. */
function digest(value: string): string {
  return createHash('sha256').update(value, 'utf8').digest('hex');
}

/**
 * Serializes subscription mutations per organization on the subscription record row. A deleted
 * organization reserves nothing: its tombstone, checked in the reservation transaction, leaves the
 * record to the cancellation and erasure of the deletion.
 */
export class DrizzleSubscriptionMutationUnitOfWork implements SubscriptionMutationUnitOfWork {
  // #region Constructor
  /** Binds tenant and system runners, the legacy baseline, the quota fence and the v2 outbox. */
  public constructor(
    private readonly tenant: TenantTransactionRunner<DatabaseSchema>,
    private readonly system: SystemTransactionRunner<DatabaseSchema>,
    private readonly legacy: BillingEntitlement,
    private readonly teamSeatFloor: number,
    private readonly fence: StripeEntitlementFence,
    private readonly outbox: Pick<SubscriptionRecordOutbox, 'append'>,
    private readonly heldFreeSeats?: number,
    private readonly tombstones?: Pick<DeletedOrganizationReader, 'isDeleted'>,
  ) {}
  // #endregion

  // #region Methods
  /** Replays, refuses or resumes a request that already has a live idempotency record. */
  public async resume(
    request: MutationRequest,
  ): Promise<MutationReservation | { readonly status: 'new' }> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      this.assertTenant(scope, request.organizationId);
      const locked = await lockSubscription(scope, request.organizationId, this.legacy);
      const existing = await this.findRequest(scope, request);
      if (existing === null) return { status: 'new' };
      return this.answerExisting(scope, request, existing, locked);
    });
  }

  /** Reserves the record for a new request, or stores the answer that needs no Stripe call. */
  public async reserve(
    request: MutationRequest,
    decide: Parameters<SubscriptionMutationUnitOfWork['reserve']>[1],
    respond: Parameters<SubscriptionMutationUnitOfWork['reserve']>[2],
  ): Promise<MutationReservation> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      const { organizationId } = request;
      this.assertTenant(scope, organizationId);
      if (await this.isDeleted(organizationId)) return { status: 'unavailable' };
      const locked = await lockSubscription(scope, organizationId, this.legacy);
      const existing = await this.findRequest(scope, request);
      if (existing !== null) return this.answerExisting(scope, request, existing, locked);
      if (locked === null) return { status: 'unavailable' };
      const { state } = locked;
      if (state.record.version !== request.ifMatch) {
        return { status: 'version-mismatch', version: state.record.version };
      }
      if (locked.reservation?.reservation_id != null) return { status: 'change-in-progress' };

      const decision = decide(state, locked.checkoutPending);
      await scope.client.query(
        `delete from subscription_requests
         where organization_id = $1 and actor_id = $2 and operation = $3 and key_digest = $4`,
        [organizationId, request.actorId, request.operation, digest(request.idempotencyKey)],
      );
      const inserted = await scope.client.query(
        `insert into subscription_requests
           (id, organization_id, actor_id, operation, key_digest, body_digest, status)
         values (uuidv7(), $1, $2, $3, $4, $5, 'pending') returning id`,
        [
          organizationId,
          request.actorId,
          request.operation,
          digest(request.idempotencyKey),
          digest(request.body),
        ],
      );
      const requestId = z.object({ id: z.uuid() }).parse(inserted.rows[0]).id;
      if (decision.kind !== 'mutate') {
        const response = respond(decision, state);
        await this.completeRequest(scope, organizationId, requestId, 'completed', response);
        return { status: 'replay', response };
      }
      // The provider key is derived from this idempotency record, whose scope is the
      // organization, the owner, the operation and the key digest, plus its own id.
      const providerKey = `billing_${requestId}`;
      const reserved = await scope.client.query(
        `update subscription_records
         set reservation_id = uuidv7(), reservation_operation = $2, reservation_actor_id = $3,
             reservation_request_id = $4, reservation_target = $5::jsonb,
             reservation_provider_key = $6,
             reservation_lease_expires_at = clock_timestamp() + interval '${leaseInterval}',
             reservation_created_at = clock_timestamp(),
             reservation_generation = reservation_generation + 1, updated_at = clock_timestamp()
         where organization_id = $1 and reservation_id is null
         returning reservation_id, reservation_generation, reservation_created_at,
           reservation_lease_expires_at`,
        [
          organizationId,
          request.operation,
          request.actorId,
          requestId,
          JSON.stringify(decision.mutation),
          providerKey,
        ],
      );
      const row = z
        .object({
          reservation_id: z.uuid(),
          reservation_generation: z.coerce.number().int().positive(),
          reservation_created_at: z.date(),
          reservation_lease_expires_at: z.date(),
        })
        .parse(reserved.rows[0]);
      return {
        status: 'claimed',
        claim: {
          organizationId,
          reservationId: row.reservation_id,
          generation: row.reservation_generation,
          operation: request.operation,
          requestId,
          actorId: request.actorId,
          providerKey,
          mutation: decision.mutation,
          createdAt: row.reservation_created_at,
          leaseExpiresAt: row.reservation_lease_expires_at,
          state,
        },
      };
    });
  }

  /** Reserves the record for a system change; the provider key derives from the reservation. */
  public async reserveSystem(
    organizationId: string,
    decide: Parameters<SubscriptionMutationUnitOfWork['reserveSystem']>[1],
  ): ReturnType<SubscriptionMutationUnitOfWork['reserveSystem']> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      this.assertTenant(scope, organizationId);
      if (await this.isDeleted(organizationId)) return { status: 'unavailable' };
      const locked = await lockSubscription(scope, organizationId, this.legacy);
      if (!locked?.exists) return { status: 'unavailable' };
      if (locked.reservation?.reservation_id != null) return { status: 'change-in-progress' };
      const decision = decide(locked.state);
      if (decision.kind !== 'mutate') {
        const { record } = locked.state;
        // A floor is spent only once an active or trialing Team period was checked and its
        // renewed quantity is already right; a past-due, unpaid or paused period keeps it until
        // it can be adjusted.
        if (
          (record.renewalSeatFloor ?? null) !== null &&
          record.plan === 'team' &&
          (record.status === 'active' || record.status === 'trialing')
        ) {
          await scope.client.query(
            `update subscription_records set renewal_seat_floor = null, updated_at = clock_timestamp()
             where organization_id = $1`,
            [organizationId],
          );
        }
        return { status: 'unchanged' };
      }
      const reserved = await scope.client.query(
        `update subscription_records
         set reservation_id = generated.id, reservation_operation = 'system',
             reservation_actor_id = null, reservation_request_id = null,
             reservation_target = $2::jsonb,
             reservation_provider_key = 'billing_system_' || generated.id::text,
             reservation_lease_expires_at = clock_timestamp() + interval '${leaseInterval}',
             reservation_created_at = clock_timestamp(),
             reservation_generation = reservation_generation + 1, updated_at = clock_timestamp()
         from (select uuidv7() as id) generated
         where organization_id = $1 and reservation_id is null
         returning reservation_id`,
        [organizationId, JSON.stringify(decision.mutation)],
      );
      if (reserved.rows.length !== 1) return { status: 'change-in-progress' };
      const claim = await this.readClaim(scope, organizationId, locked);
      return claim === null ? { status: 'unavailable' } : { status: 'claimed', claim };
    });
  }

  /** Commits the outcome under the claim's generation, with the entitlement when seats grew. */
  public async commit(
    claim: MutationClaim,
    outcome: Parameters<SubscriptionMutationUnitOfWork['commit']>[1],
    respond: Parameters<SubscriptionMutationUnitOfWork['commit']>[2],
  ): Promise<MutationResponse | null> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      const { organizationId } = claim;
      this.assertTenant(scope, organizationId);
      await lockBillingEntitlement(scope, organizationId, 'exclusive');
      const locked = await lockSubscription(scope, organizationId, this.legacy);
      if (locked === null || !this.holds(locked, claim)) return null;

      const entitlement = await this.commitEntitlement(
        scope,
        organizationId,
        locked,
        outcome.record,
        outcome.seatQuantityChanged,
      );
      if (entitlement === null) return null;
      await writeSubscriptionRecord(scope, organizationId, outcome.record);
      const state: CommittedSubscription = { record: outcome.record, entitlement };
      await this.outbox.append(scope, organizationId, claim.actorId, state, outcome.changes);
      const response = respond(state);
      if (claim.requestId !== null) {
        await this.completeRequest(scope, organizationId, claim.requestId, 'completed', response);
      }
      return response;
    });
  }

  /** Resolves the reservation, after committing what Stripe showed, and fails the request. */
  public async resolve(
    claim: MutationClaim,
    response: MutationResponse,
    observed?: RecordSync,
  ): Promise<boolean> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      const { organizationId } = claim;
      this.assertTenant(scope, organizationId);
      // Same lock order as every entitlement writer: the entitlement, then the record.
      await lockBillingEntitlement(scope, organizationId, 'exclusive');
      const locked = await lockSubscription(scope, organizationId, this.legacy);
      if (locked === null || !this.holds(locked, claim)) return false;
      if (observed?.record.version === locked.state.record.version + 1) {
        // The observed seats move the entitlement and v1 exactly as a committed change does;
        // when the quota fence refuses, the reservation stays for recovery.
        const entitlement = await this.commitEntitlement(
          scope,
          organizationId,
          locked,
          observed.record,
          observed.record.seatQuantity !== locked.state.record.seatQuantity,
        );
        if (entitlement === null) return false;
        // The record write also resolves the reservation.
        await writeSubscriptionRecord(scope, organizationId, observed.record);
        await this.outbox.append(
          scope,
          organizationId,
          claim.actorId,
          { record: observed.record, entitlement },
          observed.changes,
        );
        if (claim.requestId !== null) {
          await this.completeRequest(scope, organizationId, claim.requestId, 'failed', response);
        }
        return true;
      }
      await scope.client.query(
        `update subscription_records
         set reservation_id = null, reservation_operation = null, reservation_actor_id = null,
             reservation_request_id = null, reservation_target = null,
             reservation_provider_key = null, reservation_lease_expires_at = null,
             reservation_created_at = null, updated_at = clock_timestamp()
         where organization_id = $1`,
        [organizationId],
      );
      if (claim.requestId !== null) {
        await this.completeRequest(scope, organizationId, claim.requestId, 'failed', response);
      }
      return true;
    });
  }

  /** Lists expired reservations across tenants in a system transaction. */
  public async findExpired(
    limit: number,
  ): Promise<readonly { readonly organizationId: string; readonly reservationId: string }[]> {
    assertNoActiveTransaction();
    return this.system.run(
      async (scope) => {
        const result = await scope.client.query(
          `select organization_id, reservation_id from subscription_records
           where reservation_id is not null and reservation_lease_expires_at <= clock_timestamp()
           order by reservation_lease_expires_at limit $1`,
          [limit],
        );
        return z
          .array(z.object({ organization_id: z.uuid(), reservation_id: z.uuid() }))
          .parse(result.rows)
          .map((row) => ({
            organizationId: row.organization_id,
            reservationId: row.reservation_id,
          }));
      },
      { readOnly: true },
    );
  }

  /** Claims an expired reservation in its tenant transaction. */
  public async recover(
    organizationId: string,
    reservationId: string,
  ): Promise<MutationClaim | null> {
    assertNoActiveTransaction();
    return this.tenant.run(async (scope) => {
      this.assertTenant(scope, organizationId);
      const locked = await lockSubscription(scope, organizationId, this.legacy);
      if (locked?.reservation?.reservation_id !== reservationId) return null;
      return this.claimExpired(scope, organizationId, locked);
    });
  }

  /**
   * Moves the Team entitlement to the seat limit of a committed record quantity, through the quota
   * fence that appends `subscription.changed.v1`. Returns the entitlement in force afterwards, or
   * `null` when the fence refuses so the caller commits nothing.
   */
  private async commitEntitlement(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
    locked: LockedSubscription,
    record: MutationClaim['state']['record'],
    seatQuantityChanged: boolean,
  ): Promise<BillingEntitlement | null> {
    const entitlement = locked.state.entitlement;
    const quantity = record.seatQuantity;
    if (
      !seatQuantityChanged ||
      record.plan !== 'team' ||
      entitlement.plan !== 'team' ||
      quantity === null
    ) {
      return entitlement;
    }
    let seatLimit = effectiveTeamSeatLimit(quantity, this.teamSeatFloor);
    // While seat decreases are disabled, a Team limit that took over a larger Free allowance
    // keeps it, so the quota fence never refuses the change.
    if (
      this.heldFreeSeats !== undefined &&
      seatLimit < entitlement.seatLimit &&
      entitlement.seatLimit <= this.heldFreeSeats
    ) {
      seatLimit = entitlement.seatLimit;
    }
    if (seatLimit === entitlement.seatLimit) return entitlement;
    const next: BillingEntitlement = {
      plan: 'team',
      seatLimit,
      storageByteLimit: entitlement.storageByteLimit,
      version: entitlement.version + 1,
    };
    const scheduledCancellation = record.scheduledPlanChange !== null;
    const authorized = await this.fence.authorizeChange(
      scope,
      organizationId,
      {
        kind: 'apply',
        plan: 'team',
        limits: { seats: entitlement.seatLimit, storageBytes: entitlement.storageByteLimit },
        scheduledCancellation,
      },
      {
        kind: 'apply',
        plan: 'team',
        limits: { seats: seatLimit, storageBytes: next.storageByteLimit },
        scheduledCancellation,
      },
      next.version,
    );
    if (!authorized) return null;
    await writeEntitlementSnapshot(scope, organizationId, next, scheduledCancellation);
    return next;
  }

  /** Maps a live idempotency record to its answer, resuming an abandoned holder. */ private async answerExisting(
    scope: TransactionScope<DatabaseSchema>,
    request: MutationRequest,
    existing: RequestRow,
    locked: LockedSubscription | null,
  ): Promise<MutationReservation> {
    if (existing.body_digest !== digest(request.body)) return { status: 'key-reused' };
    if (existing.status !== 'pending') {
      const response = responseSchema.safeParse(existing.response_body);
      return response.success
        ? { status: 'replay', response: response.data }
        : { status: 'unavailable' };
    }
    const reservation = locked?.reservation;
    if (locked === null || reservation?.reservation_request_id !== existing.id) {
      return { status: 'unavailable' };
    }
    if (reservation.leased === true) return { status: 'in-progress' };
    const claim = await this.claimExpired(scope, request.organizationId, locked);
    return claim === null ? { status: 'unavailable' } : { status: 'claimed', claim };
  }

  /** Fences out the former holder: generation plus one and a renewed lease. */
  private async claimExpired(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
    locked: LockedSubscription,
  ): Promise<MutationClaim | null> {
    const reservation = locked.reservation;
    if (reservation?.reservation_id == null || reservation.leased === true) return null;
    await scope.client.query(
      `update subscription_records
       set reservation_generation = reservation_generation + 1,
           reservation_lease_expires_at = clock_timestamp() + interval '${leaseInterval}',
           updated_at = clock_timestamp()
       where organization_id = $1 and reservation_id = $2`,
      [organizationId, reservation.reservation_id],
    );
    return this.readClaim(scope, organizationId, locked);
  }

  /** Reads the reservation columns again and builds the holder's claim. */
  private async readClaim(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
    locked: LockedSubscription,
  ): Promise<MutationClaim | null> {
    const result = await scope.client.query(
      `select reservation_id, reservation_operation, reservation_actor_id, reservation_request_id,
         reservation_target, reservation_provider_key, reservation_created_at,
         reservation_lease_expires_at, reservation_generation
       from subscription_records where organization_id = $1 and reservation_id is not null`,
      [organizationId],
    );
    const parsed = z
      .object({
        reservation_id: z.uuid(),
        reservation_operation: z.enum([
          'update-seats',
          'cancel-seat-change',
          'schedule-plan-change',
          'cancel-plan-change',
          'system',
        ]),
        reservation_actor_id: z.uuid().nullable(),
        reservation_request_id: z.uuid().nullable(),
        reservation_target: z.unknown(),
        reservation_provider_key: z.string(),
        reservation_created_at: z.date(),
        reservation_lease_expires_at: z.date(),
        reservation_generation: z.coerce.number().int().positive(),
      })
      .safeParse(result.rows[0]);
    if (!parsed.success) return null;
    const row = parsed.data;
    return {
      organizationId,
      reservationId: row.reservation_id,
      generation: row.reservation_generation,
      operation: row.reservation_operation === 'system' ? null : row.reservation_operation,
      requestId: row.reservation_request_id,
      actorId: row.reservation_actor_id,
      providerKey: row.reservation_provider_key,
      mutation: toSubscriptionMutation(row.reservation_target),
      createdAt: row.reservation_created_at,
      leaseExpiresAt: row.reservation_lease_expires_at,
      state: locked.state,
    };
  }

  /** Whether the claim still holds the locked record's reservation. */
  private holds(locked: LockedSubscription, claim: MutationClaim): boolean {
    return (
      locked.reservation?.reservation_id === claim.reservationId &&
      locked.reservation.reservation_generation === claim.generation
    );
  }

  /** Finds the live idempotency record of the request's scope. */
  private async findRequest(
    scope: TransactionScope<DatabaseSchema>,
    request: MutationRequest,
  ): Promise<RequestRow | null> {
    const result = await scope.client.query(
      `select id, body_digest, status, response_body,
         created_at > clock_timestamp() - interval '24 hours' as live
       from subscription_requests
       where organization_id = $1 and actor_id = $2 and operation = $3 and key_digest = $4
       limit 1 for update`,
      [request.organizationId, request.actorId, request.operation, digest(request.idempotencyKey)],
    );
    if (result.rows[0] === undefined) return null;
    const row = requestRow.parse(result.rows[0]);
    // A pending request stays live while its reservation is unresolved, whatever its age.
    return row.live || row.status === 'pending' ? row : null;
  }

  /** Stores the answer of an idempotency record. */
  private async completeRequest(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
    requestId: string,
    status: 'completed' | 'failed',
    response: MutationResponse,
  ): Promise<void> {
    await scope.client.query(
      `update subscription_requests
       set status = $3, response_status = $4, response_body = $5::jsonb,
           completed_at = clock_timestamp()
       where organization_id = $1 and id = $2`,
      [organizationId, requestId, status, response.status, JSON.stringify(response)],
    );
  }

  /** Whether the organization is deleted, under its deletion lock in the current transaction. */
  private async isDeleted(organizationId: string): Promise<boolean> {
    return (await this.tombstones?.isDeleted(organizationId)) === true;
  }

  /** Refuses an explicit tenant different from the transaction context. */
  private assertTenant(scope: TransactionScope<DatabaseSchema>, organizationId: string): void {
    if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
      throw new Error('Subscription mutation organization does not match the tenant scope.');
    }
  }
  // #endregion
}

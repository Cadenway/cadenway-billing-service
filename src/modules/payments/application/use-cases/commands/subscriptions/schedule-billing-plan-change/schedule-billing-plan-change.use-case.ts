import { decidePlanChange } from '../../../../../domain/policies/subscriptions/subscription-mutation.policy.js';
import type { MutationResult } from '../../../../models/subscriptions/mutation-result.model.js';
import type { ActiveSeatReader } from '../../../../ports/outbound/providers/subscriptions/active-seat-reader.port.js';
import type { SubscriptionMutationRunner } from '../../../../services/subscriptions/subscription-mutation-runner.service.js';
import type { ScheduleBillingPlanChangeInput } from './schedule-billing-plan-change.input.js';

/**
 * Schedules the return to Free (`scheduleBillingPlanChangeInternal`): the bound subscription ends
 * at the end of the period and the Team entitlement stays until Stripe confirms the cancellation.
 * Usage above the Free limits is refused with `billing.usage-exceeds-plan`.
 */
export class ScheduleBillingPlanChange {
  // #region Constructor
  /** Binds the mutation protocol, Organization's seat count and the Free return settings. */
  public constructor(
    private readonly runner: SubscriptionMutationRunner,
    private readonly seats: ActiveSeatReader,
    private readonly settings: {
      readonly returnEnabled: boolean;
      readonly freeLimits: { readonly seats: number; readonly storageBytes: number };
    },
  ) {}
  // #endregion

  // #region Methods
  /** Runs the request under the subscription mutation reservation. */
  public execute(input: ScheduleBillingPlanChangeInput): Promise<MutationResult> {
    return this.runner.run(
      {
        organizationId: input.organizationId,
        actorId: input.actorId,
        operation: 'schedule-plan-change',
        idempotencyKey: input.idempotencyKey,
        body: JSON.stringify({ plan: input.plan }),
        ifMatch: input.ifMatch,
      },
      // Usage is read for a new key only, so a replay never depends on its availability.
      async () => {
        const [seatsInUse, storageBytesUsed] = await Promise.all([
          this.seats.read(input.organizationId),
          input.readStorageBytesUsed(),
        ]);
        return seatsInUse === null || storageBytesUsed === null
          ? null
          : { seatsInUse, storageBytesUsed };
      },
      (state, _checkoutPending, usage) =>
        decidePlanChange(state.record, {
          returnEnabled: this.settings.returnEnabled,
          seatsInUse: usage.seatsInUse,
          storageBytesUsed: usage.storageBytesUsed,
          freeLimits: this.settings.freeLimits,
        }),
      (usage) => usage.seatsInUse,
    );
  }
  // #endregion
}

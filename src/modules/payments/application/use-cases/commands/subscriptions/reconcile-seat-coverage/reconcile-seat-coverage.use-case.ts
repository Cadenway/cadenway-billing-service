import { decideSeatCoverage } from '../../../../../domain/policies/subscriptions/seat-coverage.policy.js';
import type { ActiveSeatReader } from '../../../../ports/outbound/providers/subscriptions/active-seat-reader.port.js';
import type { SubscriptionMutationRunner } from '../../../../services/subscriptions/subscription-mutation-runner.service.js';
import type { ReconcileSeatCoverageInput } from './reconcile-seat-coverage.input.js';

/**
 * Keeps a Team period covered by the active seats Organization reports
 * (`getBillingActiveSeatCountInternal`): it applies the renewal quantity of a decrease, raises
 * the billed quantity above the seats in use, or moves a pending decrease with them, through the
 * subscription mutation protocol with the Billing system actor. `deferred` while another change
 * holds the record or a dependency cannot answer; a later pass retries.
 */
export class ReconcileSeatCoverage {
  // #region Constructor
  /** Binds the mutation protocol and Organization's seat count. */
  public constructor(
    private readonly runner: Pick<SubscriptionMutationRunner, 'runSystem'>,
    private readonly seats: ActiveSeatReader,
  ) {}
  // #endregion

  // #region Methods
  /** Reads the active seats outside any transaction, then decides under the record lock. */
  public async execute(
    input: ReconcileSeatCoverageInput,
  ): Promise<'applied' | 'unchanged' | 'deferred'> {
    const seatsInUse = await this.seats.read(input.organizationId);
    if (seatsInUse === null) return 'deferred';
    return this.runner.runSystem(input.organizationId, (state) =>
      decideSeatCoverage(state.record, seatsInUse),
    );
  }
  // #endregion
}

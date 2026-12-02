import type { MeteringStartRegistry } from '../../../../ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { StartMonthlyMeteringInput } from './start-monthly-metering.input.js';

/**
 * Records when Billing started consuming the source events of a metric, after its durable consumer
 * was registered: a failed registration leaves no start. The start is kept while the same durable
 * delivers, since its undelivered messages stay on the stream. A durable created again (deleted, or
 * lost with its stream) restarts it, because the events published before the new durable may have
 * left the stream. The result is `measuredSince` of `getBillingUsageInternal`.
 */
export class StartMonthlyMetering {
  // #region Constructor
  /** Receives the deployment-wide start registry. */
  public constructor(private readonly registry: MeteringStartRegistry) {}
  // #endregion

  // #region Methods
  /** Returns the start of the metric's current coverage. */
  public execute(input: StartMonthlyMeteringInput): Promise<Date> {
    return this.registry.recordStart(input.metric, input.consumerCreatedAt);
  }
  // #endregion
}

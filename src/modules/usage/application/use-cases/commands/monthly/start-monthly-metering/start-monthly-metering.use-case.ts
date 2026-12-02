import type { MeteringStartRegistry } from '../../../../ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { StartMonthlyMeteringInput } from './start-monthly-metering.input.js';

/**
 * Records the metric's metering generation after its durable was registered, so a failed
 * registration leaves no start. The same durable keeps the current generation, since its
 * undelivered messages stay on the stream; a later durable starts a new generation at its creation
 * time. The generation start is `measuredSince` of `getBillingUsageInternal`.
 */
export class StartMonthlyMetering {
  // #region Constructor
  /** Receives the deployment-wide start registry. */
  public constructor(private readonly registry: MeteringStartRegistry) {}
  // #endregion

  // #region Methods
  /** Returns the start of the metric's current measurement. */
  public execute(input: StartMonthlyMeteringInput): Promise<Date> {
    return this.registry.syncStart(input.metric, input.consumerCreatedAt);
  }
  // #endregion
}

import type { MeteringStartRegistry } from '../../../../ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { StartMonthlyMeteringInput } from './start-monthly-metering.input.js';

/**
 * Brings a metric's measurement in step with its durable after the durable was registered, so a
 * failed registration leaves no start. The same durable keeps the stored start, since its
 * undelivered messages stay on the stream. A durable created again restarts the measurement at its
 * creation time and drops the metric's counters of that month and later. The start is
 * `measuredSince` of `getBillingUsageInternal`.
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

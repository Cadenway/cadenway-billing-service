import type { MeteringStartRegistry } from '../../../../ports/outbound/persistence/monthly/metering-start-registry.port.js';
import type { StartMonthlyMeteringInput } from './start-monthly-metering.input.js';

/**
 * Records when Billing started consuming the source events of a metric, before its durable consumer
 * starts. The first start is kept across restarts and replicas: it is `measuredSince` of
 * `getBillingUsageInternal`.
 */
export class StartMonthlyMetering {
  // #region Constructor
  /** Receives the deployment-wide start registry. */
  public constructor(private readonly registry: MeteringStartRegistry) {}
  // #endregion

  // #region Methods
  /** Returns the first recorded start of the metric. */
  public execute(input: StartMonthlyMeteringInput): Promise<Date> {
    return this.registry.recordStart(input.metric);
  }
  // #endregion
}

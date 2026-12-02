import {
  API_USAGE_RECORDED_V1,
  eventSchemas as apiGatewayEvents,
} from '@cadenway/contracts/events/api-gateway';
import {
  AUTOMATION_EXECUTED_V1,
  eventSchemas as automationEvents,
} from '@cadenway/contracts/events/automation-service';
import { requireOrganizationId } from '@cadenway/nest-common';
import type { EventConsumers } from '@cadenway/nest-messaging';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { RecordMonthlyUsage } from '../../../../application/use-cases/commands/monthly/record-monthly-usage/record-monthly-usage.use-case.js';
import type { StartMonthlyMeteringInput } from '../../../../application/use-cases/commands/monthly/start-monthly-metering/start-monthly-metering.input.js';
import type { StartMonthlyMetering } from '../../../../application/use-cases/commands/monthly/start-monthly-metering/start-monthly-metering.use-case.js';

/** Local name of the durable that sums `api-usage.recorded.v1` into monthly API calls. */
export const countApiUsageHandlerName = 'count-api-usage';

/** Local name of the durable that counts `automation.executed.v1` into monthly automation runs. */
export const countAutomationRunsHandlerName = 'count-automation-runs';

/** Which monthly metrics this replica consumes. */
export interface MonthlyMeteringFlags {
  // #region Properties
  /** `BILLING_API_USAGE_METERING_ENABLED`. */
  readonly apiUsage: boolean;

  /** `BILLING_AUTOMATION_RUN_METERING_ENABLED`. */
  readonly automationRuns: boolean;
  // #endregion
}

/**
 * Connects the monthly counters to their durable consumers on `EVENTS`. The kit validates each
 * payload with the generated schema and runs the handler in its receipt transaction, in the
 * event's organization context, so a redelivered event `id` adds nothing.
 *
 * These durables stay outside the usage rebuild advisory set (`usageObservationHandlerNames`): a
 * monthly flow cannot be rebuilt from Organization or Storage pages, so a terminated delivery only
 * lowers the counter, which the contract defines as a lower bound.
 *
 * A metric's start is recorded only once its durable is registered, with the durable's broker
 * creation time: a failed registration leaves no start, and a later durable starts a new generation.
 */
export class MonthlyUsageEventsHandler implements OnApplicationBootstrap {
  // #region Constructor
  /** Uses the kit consumer, the counter and the start registry, and the per-metric flags. */
  public constructor(
    private readonly consumers: Pick<EventConsumers, 'subscribe' | 'readProgress'>,
    private readonly record: Pick<RecordMonthlyUsage, 'execute'>,
    private readonly start: Pick<StartMonthlyMetering, 'execute'>,
    private readonly flags: MonthlyMeteringFlags,
  ) {}
  // #endregion

  // #region Methods
  /** Registers each enabled metric's durable, then records its start; a disabled one never starts. */
  public async onApplicationBootstrap(): Promise<void> {
    if (this.flags.apiUsage) {
      await this.consumers.subscribe({
        handler: countApiUsageHandlerName,
        schemas: apiGatewayEvents,
        event: API_USAGE_RECORDED_V1,
        deliverPolicy: 'all',
        handle: async (payload, context): Promise<void> => {
          context.signal.throwIfAborted();
          await this.record.execute({
            organizationId: verifiedTenant(payload.organizationId),
            metric: 'api-calls',
            countedAt: new Date(payload.windowStart),
            units: payload.calls,
          });
          context.signal.throwIfAborted();
        },
      });
      await this.recordStart('api-calls', countApiUsageHandlerName);
    }
    if (this.flags.automationRuns) {
      await this.consumers.subscribe({
        handler: countAutomationRunsHandlerName,
        schemas: automationEvents,
        event: AUTOMATION_EXECUTED_V1,
        deliverPolicy: 'all',
        handle: async (payload, context): Promise<void> => {
          context.signal.throwIfAborted();
          await this.record.execute({
            organizationId: verifiedTenant(payload.organizationId),
            metric: 'automation-runs',
            countedAt: new Date(payload.occurredAt),
            units: 1,
          });
          context.signal.throwIfAborted();
        },
      });
      await this.recordStart('automation-runs', countAutomationRunsHandlerName);
    }
  }

  /**
   * Reads the registered durable's broker identity and records the metric's start with it.
   *
   * @throws {Error} When the broker cannot confirm the durable, so the application does not start
   * counting without a recorded start.
   */
  private async recordStart(
    metric: StartMonthlyMeteringInput['metric'],
    handler: string,
  ): Promise<void> {
    const progress = await this.consumers.readProgress([handler]);
    const durable = progress?.consumers.find((consumer) => consumer.handler === handler);
    if (durable === undefined) {
      throw new Error('The broker did not confirm the monthly usage durable.');
    }
    await this.start.execute({ metric, consumerCreatedAt: durable.createdAt });
  }
  // #endregion
}

/** Requires the kit's event organization context to match the payload tenant. */
function verifiedTenant(payloadOrganizationId: string): string {
  const organizationId = requireOrganizationId();
  if (organizationId !== payloadOrganizationId) {
    throw new Error('Monthly usage requires the source event tenant.');
  }
  return organizationId;
}

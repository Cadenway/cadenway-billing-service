import {
  eventSchemas as organizationEvents,
  ORGANIZATION_DELETED_V1,
} from '@cadenway/contracts/events/organization-service';
import { requireOrganizationId } from '@cadenway/nest-common';
import type { EventConsumers } from '@cadenway/nest-messaging';
import type { OnApplicationBootstrap } from '@nestjs/common';

import type { RecordOrganizationDeletion } from '../../../../application/use-cases/commands/tombstones/record-organization-deletion/record-organization-deletion.use-case.js';

/** Local name of the durable `billing-service__record-organization-deleted`. */
export const organizationDeletedHandlerName = 'record-organization-deleted';

/**
 * Consumes `organization.deleted.v1`, the only deletion event Billing consumes: it does nothing on
 * `organization.deletion-scheduled.v1` or `organization.deletion-cancelled.v1`
 * (`asyncapi/organization-service.yaml`, `x-consumers`). The kit validates the payload, drops a
 * repeated event `id` and runs the handler in its receipt transaction in the event's organization,
 * so the tombstone and the receipt commit together.
 */
export class OrganizationDeletedHandler implements OnApplicationBootstrap {
  // #region Properties
  /** Settles once the durable is registered, or at once when the consumer is disabled. */
  private readonly registration: Promise<void>;

  private settle: () => void = () => undefined;
  // #endregion

  // #region Constructor
  /** Uses the kit consumer, the tombstone recording and `BILLING_ORGANIZATION_DELETION_ENABLED`. */
  public constructor(
    private readonly consumers: Pick<EventConsumers, 'subscribe'>,
    private readonly record: Pick<RecordOrganizationDeletion, 'execute'>,
    private readonly enabled: boolean,
  ) {
    this.registration = new Promise((resolve) => {
      this.settle = resolve;
    });
  }
  // #endregion

  // #region Methods
  /** Registers the durable, before the recovery of missed deletions reads its first page. */
  public async onApplicationBootstrap(): Promise<void> {
    if (!this.enabled) {
      this.settle();
      return;
    }
    await this.consumers.subscribe({
      handler: organizationDeletedHandlerName,
      schemas: organizationEvents,
      event: ORGANIZATION_DELETED_V1,
      deliverPolicy: 'all',
      handle: async (payload, context): Promise<void> => {
        context.signal.throwIfAborted();
        const organizationId = requireOrganizationId();
        if (organizationId !== payload.organizationId) {
          throw new Error('The deletion requires the source event tenant.');
        }
        await this.record.execute({
          organizationId,
          deletedAt: new Date(payload.occurredAt),
          eventId: payload.id,
        });
        context.signal.throwIfAborted();
      },
    });
    this.settle();
  }

  /** Resolves once the consumer is registered; the recovery starts after it. */
  public registered(): Promise<void> {
    return this.registration;
  }
  // #endregion
}

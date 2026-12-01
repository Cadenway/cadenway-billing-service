import {
  eventSchemas as billingEvents,
  SALES_REQUEST_SUBMITTED_V1,
} from '@cadenway/contracts/events/billing-service';
import type { DatabaseSchema, TransactionScope } from '@cadenway/nest-common/database';
import type { AppendedEvent, OutboxWriter } from '@cadenway/nest-messaging/outbox/writer';

import type { SalesRequestRecord } from '../../../../application/models/requests/sales-request-record.model.js';

/**
 * Appends the restricted `sales-request.submitted.v1` in the request's tenant transaction. The
 * kit routes it to `restricted.sales-request.submitted.v1` on `EVENTS_RESTRICTED` because the
 * messaging module lists it as restricted, and redacts the outbox row once it is sent.
 */
export class SalesRequestOutbox {
  // #region Constructor
  /** Uses the writer that validates the payload and supplies the event identity. */
  public constructor(private readonly writer: Pick<OutboxWriter, 'append'>) {}
  // #endregion

  // #region Methods
  /** Persists the request for notification-service, with the owner as actor. */
  public append(
    scope: TransactionScope<DatabaseSchema>,
    organizationId: string,
    actorId: string,
    salesRequestId: string,
    record: SalesRequestRecord,
  ): Promise<AppendedEvent> {
    if (scope.kind !== 'tenant' || scope.organizationId !== organizationId) {
      throw new Error('Sales request events require the organization transaction.');
    }
    return this.writer.append(scope, billingEvents, SALES_REQUEST_SUBMITTED_V1, {
      organizationId,
      actor: { type: 'user', id: actorId },
      version: 1,
      salesRequestId,
      ...record,
    });
  }
  // #endregion
}

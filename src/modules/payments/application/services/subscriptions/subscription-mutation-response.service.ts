import type { MutationDecision } from '../../../domain/value-objects/subscriptions/mutation-decision.value-object.js';
import type { CommittedSubscription } from '../../models/subscriptions/committed-subscription.model.js';
import type { MutationRequest } from '../../models/subscriptions/mutation-request.model.js';
import type { MutationResponse } from '../../models/subscriptions/mutation-response.model.js';

/** The answer when Billing cannot complete a change or establish its outcome. */
export const unavailableResponse: MutationResponse = {
  kind: 'problem',
  status: 503,
  code: 'billing.unavailable',
};

/**
 * Builds the success body of an owner operation from the committed state: `BillingSeatChange`
 * for the seats, `BillingPlanChangeResult` for the scheduled return to Free, and an empty `204`
 * for the cancellations. `seatsInUse` is the active seat count Billing read for the request.
 */
export function committedResponse(
  operation: MutationRequest['operation'],
  state: CommittedSubscription,
  seatsInUse: number,
): MutationResponse {
  const { record, entitlement } = state;
  switch (operation) {
    case 'update-seats':
      return {
        kind: 'ok',
        status: 200,
        version: record.version,
        body: {
          version: record.version,
          seats: {
            used: seatsInUse,
            limit: entitlement.seatLimit,
            quantity: record.seatQuantity,
          },
          scheduledSeatChange:
            record.scheduledSeatChange === null
              ? null
              : {
                  requestedQuantity: record.scheduledSeatChange.requestedQuantity,
                  quantity: record.scheduledSeatChange.quantity,
                  effectiveAt: record.scheduledSeatChange.effectiveAt.toISOString(),
                },
        },
      };
    case 'schedule-plan-change':
      return {
        kind: 'ok',
        status: 200,
        version: record.version,
        body: {
          version: record.version,
          scheduledPlanChange:
            record.scheduledPlanChange === null
              ? null
              : {
                  plan: record.scheduledPlanChange.plan,
                  effectiveAt: record.scheduledPlanChange.effectiveAt.toISOString(),
                },
        },
      };
    case 'cancel-seat-change':
    case 'cancel-plan-change':
      return { kind: 'ok', status: 204, version: record.version, body: null };
  }
}

/** Builds the stored answer of a request Billing settles without a Stripe change. */
export function decisionResponse(
  operation: MutationRequest['operation'],
  decision: MutationDecision,
  state: CommittedSubscription,
  seatsInUse: number,
): MutationResponse {
  if (decision.kind === 'refuse') {
    return {
      kind: 'problem',
      status: 409,
      code: `billing.${decision.code}`,
      ...(decision.details === undefined ? {} : { details: decision.details }),
    };
  }
  return committedResponse(operation, state, seatsInUse);
}

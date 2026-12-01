import type { SubscriptionChange } from './subscription-change.value-object.js';
import type { SubscriptionRecord } from './subscription-record.value-object.js';

/** Whether Stripe shows the change a reservation intended, and the record it commits then. */
export type MutationOutcome =
  | {
      readonly kind: 'present';
      readonly record: SubscriptionRecord;
      readonly changes: readonly SubscriptionChange[];
      readonly seatQuantityChanged: boolean;
    }
  | { readonly kind: 'absent' };

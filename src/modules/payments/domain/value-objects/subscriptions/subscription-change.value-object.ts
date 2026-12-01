/** A fact recorded by a new subscription record version (`changes` of `subscription.changed.v2`). */
export type SubscriptionChange =
  | 'subscribed'
  | 'seats-increased'
  | 'seat-decrease-scheduled'
  | 'seat-decrease-adjusted'
  | 'seat-decrease-cancelled'
  | 'seats-decreased'
  | 'plan-change-scheduled'
  | 'plan-change-cancelled'
  | 'plan-changed'
  | 'renewed'
  | 'status-changed'
  | 'price-changed'
  | 'reconciled';

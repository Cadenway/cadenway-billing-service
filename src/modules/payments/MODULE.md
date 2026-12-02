# Payments

## Purpose

Authenticates Stripe payment deliveries. Stripe owns hosted checkout and card data.

## Public entry points

| Entry point                                               | Consumers                   |
| --------------------------------------------------------- | --------------------------- |
| `payments.module`                                         | `usage`, `sales`, `erasure` |
| `public/subscriptions/get-billing-entitlement`            | `usage`                     |
| `public/subscriptions/read-subscription-details`          | `usage`                     |
| `public/subscriptions/schedule-billing-plan-change`       | `usage`                     |
| `public/subscriptions/get-subscription-summary`           | `sales`                     |
| `public/subscriptions/migrate-free-entitlement`           | `usage`                     |
| `public/erasure/cancel-deleted-organization-subscription` | `erasure`                   |
| `public/erasure/erase-organization-payments`              | `erasure`                   |

## Owned tables

- `stripe_bindings` records the current Stripe customer and subscription for an organization.
  Its version fences changes after a provider read outside the database transaction. Each
  Stripe customer and subscription belongs to at most one organization.
- `stripe_subscription_snapshots` stores the last committed plan, limits, cancellation state and
  entitlement version for the organization.
- `stripe_reconciliation_receipts` records settled provider events by organization and event ID.
- `stripe_checkout_attempts` reserves one unresolved hosted Checkout per organization, with
  a hashed key per actor. It stores a short lease, immutable Stripe request parameters and
  the response needed for replay.
- `stripe_checkout_receipts` deduplicates authenticated terminal Checkout deliveries. An expired
  session can have a receipt before any subscription binding exists.
- `stripe_webhook_inbox` admits verified event and provider identities with the locally resolved
  tenant. It holds lease and retry state, without storing request bodies or Stripe credentials.

- `subscription_records` holds the versioned subscription record of an organization (plan, status,
  price, period, billed quantity, Stripe schedule, scheduled seat decrease and return to Free)
  and its single subscription mutation reservation: operation, owner, idempotency record, target
  Stripe parameters, provider key, lease and fencing generation. A row exists from the first paid
  subscription; version zero is an organization without one.
- `subscription_requests` holds the Billing idempotency records of owner requests: the key and
  body digests, the stored response replayed for 24 hours, and the id the Stripe idempotency key
  of a mutation is derived from.

Migration `0003_stripe_reconciliation.sql` creates the binding, snapshot and receipt tables
with forced tenant RLS.
Migration `0004_stripe_binding_unique.sql` adds independent unique indexes for the provider
identities before Stripe admission is activated. The indexes build transactionally on the
previously dormant Stripe binding table. If the table has been populated ahead of activation,
check for duplicate provider identities and allow time for the build's write lock before rollout.
Migration `0005_stripe_receipt_event_unique.sql` adds an account-wide event ID guard to the
dormant receipts table. Existing tenant scoping stays in place. A collision at settlement
rolls back the entitlement and its receipt. The prior Billing release can run with these
additive indexes in place.
Migration `0006_stripe_checkout_attempts.sql` adds the Checkout table with forced tenant RLS.
Migration `0007_stripe_checkout_settlement.sql` adds the receipt table with forced RLS and
unique provider keys. Global webhook lookup policies permit reads only for the exact provider
key or event ID selected in the system transaction.
Migration `0008_stripe_checkout_recovery.sql` adds the provider's session ID, immutable
expiration deadline and a digest of the dispatch credential. These fields are nullable
for attempts submitted by the earlier binary.
Migration `0009_stripe_webhook_inbox.sql` adds the inbox with forced RLS and a due-delivery
index. A worker-only system scope can claim pending rows. Other writes use the resolved tenant.
Migration `0010_stripe_checkout_customer.sql` adds the customer ID to the immutable Checkout
request. The value is nullable for earlier reservations and initial purchases.
Migration `0018_free_snapshot_without_binding.sql` drops the foreign key from the snapshot to the
binding, so an organization that never paid can hold the Free snapshot the Free limits migration
commits; it only relaxes a constraint, and the previous binary keeps working.
Migration `0016_subscription_renewal_floor.sql` adds the nullable requested quantity of a
decrease Stripe applied at the renewal, kept until Billing sets the renewed period from the active
seats; the previous binary ignores it.
Migration `0014_stripe_checkout_interval.sql` adds the nullable requested interval to the
Checkout reservation; `null` is the configured Checkout price, as for earlier reservations.
Migration `0013_subscription_records.sql` adds both subscription tables with forced tenant RLS
and an index of reserved records by lease expiry for the recovery worker. A Team organization
settled before it gets its record from an authenticated Stripe read: on its first details read or
mutation, and from the recovery worker, which creates a bounded batch of missing records every
pass, under the entitlement and binding locks, with a `reconciled` v2 event. Rollback: the
previous binary ignores both tables.

## API

- `POST /internal/v1/billing/checkout` starts hosted Team Checkout for the verified Gateway
  user and organization. Gateway checks the owner's current role before forwarding every call.
  The service replays the original URL for the same actor and key for 24 hours. The optional
  `interval` selects the active Team price of that interval among the prices the plan catalog
  offers (the configured Checkout price when absent); without one it answers
  `409 billing.price-unavailable`. The interval is stored with the reservation, so the same key
  with another interval answers `422 idempotency.key-reused`.
- `POST /internal/v1/billing/webhooks/stripe` verifies the exact raw bytes after the signed
  global Gateway identity is established. Replies are private and noncacheable. Unsupported
  verified event types receive an empty 204. A supported event receives 204 after committed
  inbox admission, durable synchronous settlement or a confirmed duplicate.
  The account-wide receipt is checked before looking up the binding, so a replay can stop
  even if its original customer or subscription has since been replaced.
  Missing bindings and failed admissions return `503 billing.unavailable`. For events settled
  synchronously, deferred settlement and settlement errors also return 503.
- `GET /internal/v1/billing/entitlement` reads the committed plan, limits and version for the
  tenant in a verified Organization or Storage system token whose actor ID matches its
  issuer. Replies are private and noncacheable. A successful read with no committed snapshot
  returns the Free limits at version zero. An unavailable or invalid snapshot returns 503.
  The read is available independently of Stripe, NATS and the Usage feature flag.
- `GET /internal/v1/billing/invoices` reads the customer binding for the organization from a
  verified Gateway user token. It returns an empty first page for an organization without a
  binding. Linked reads use a bounded Stripe page and an encrypted cursor bound to the
  organization, customer and configured mode. Replies are private and noncacheable.

- `PUT /internal/v1/billing/subscription/seats` (`updateBillingSeatsInternal`),
  `DELETE /internal/v1/billing/subscription/scheduled-seat-change`
  (`cancelBillingSeatChangeInternal`) and
  `DELETE /internal/v1/billing/subscription/scheduled-plan-change`
  (`cancelBillingPlanChangeInternal`) take a Gateway user token, `If-Match` and
  `Idempotency-Key`, run the subscription mutation protocol and answer with the record version
  as `ETag`. Usage serves `PUT .../scheduled-plan-change` with the storage it measures and
  `GET .../details`, both through the public entries above. Without Stripe settlement, an API
  key and Organization's signed seat count, they answer `503 billing.unavailable`.

- `POST /internal/v1/billing/portal` (`openBillingPortalInternal`) creates a Stripe Billing Portal
  session for the bound customer with `BILLING_STRIPE_PORTAL_CONFIGURATION_ID`, returning to
  `BILLING_WEB_ORIGIN` followed by the validated `returnPath` or `BILLING_WEB_BILLING_PATH`;
  `payment-method-update` opens that flow. Without a binding it answers
  `409 billing.customer-missing`; without a portal configuration or on a Stripe failure,
  `503 billing.unavailable`. Nothing is stored or replayed.

## Events emitted

- `subscription.changed.v1` carries the complete plan, limits and version after an authorized
  change, using the Billing system actor and the same tenant transaction as the snapshot
  and receipt. Delivery is at least once and can arrive out of order.
- `subscription.changed.v2` carries every member of the subscription record after each new
  version, with the facts of the version (`changes`) and the owner as actor for an owner's
  request or the Checkout the owner started, the Billing system actor otherwise. It is appended
  in the transaction of the record, alongside v1 when the entitlement changes too.

## Events consumed

None. The Tombstones module consumes `organization.deleted.v1`; Payments checks its tombstones.

## Invariants

- Deletion of an organization: `CancelDeletedOrganizationSubscription` first ends every Checkout
  reservation sent to Stripe and not resolved: it finds its session when the id was never
  committed; only Stripe's complete answer that no session exists in the reservation's creation
  window, once its absolute expiry plus five minutes has passed, closes it, and any error,
  timeout, malformed, ambiguous or partial answer defers the deletion and erases nothing. It
  expires an open session (`checkout.sessions.expire`) and reads it again, so a session that
  completed meanwhile yields its subscription. It then cancels at once the bound subscription and
  every such Checkout subscription (`prorate: false`, `invoice_now: false`: no proration credit,
  no refund, no final invoice), keeps the customers and their invoices at Stripe, and completes
  only once Stripe reads show every session ended and every subscription `canceled` (or
  `incomplete_expired`). It waits while a reservation is unresolved, and the tombstone, checked in
  the reservation transaction, refuses every new owner or system reservation, so it is serialized
  with the subscription mutations. Its idempotency keys derive from
  `billing_deletion_<erasure key>`, the erasure key being the id of `organization.deleted.v1` (or
  an id generated for a recovered deletion): `:<subscription>:cancel-now` and
  `:<session>:expire`. A retry inside Stripe's window replays them, a later one is refused for an
  ended session or subscription and the read decides. It reports the customer and every Checkout
  of the organization, which the tombstone keeps before the erasure.
  `EraseOrganizationPayments` then deletes, 500 rows per table and transaction under the
  entitlement lock, the Checkout receipts and reservations, the webhook inbox, the reconciliation
  receipts, the idempotency records, then the binding, the record and the snapshot.
- A deleted organization reads no entitlement (`GetBillingEntitlement` rejects, so the
  entitlement, usage and quota status routes answer `503 billing.unavailable`), migrates no Free
  limits, reserves no mutation, claims or dispatches no Checkout (the tombstone is checked in the
  claim and in the transaction that commits each request before it is sent to Stripe) and admits
  no inbox delivery (checked in the inbox write transaction). Each check holds the shared deletion
  lock that the erasure takes exclusively before reading the reservations and the binding. A Stripe delivery for it, through its binding, its Checkout
  reservation, the inbox or, once its rows are erased, the customer or the Checkout (client
  reference or session) kept on its tombstone, is acknowledged (204 or settled) and ignored;
  Checkout settlement settles nothing for it.

- The original UTF-8 request bytes are bounded by the service JSON body limit.
- The signature header contains one recent timestamp and a valid Stripe `v1` signature for an
  active endpoint secret. Multiple signatures support rotation.
- The adapter authenticates the body before parsing JSON. It returns an object that downstream
  processing must validate before using the Stripe event ID and type.
- Verification failures report a category without including the body, header or signing secret.
- Reconciliation requires a verified current customer and subscription binding. An event cannot
  choose the organization or supply the entitlement limits.
- Each environment uses one Stripe account and mode. The global binding reader requires the
  exact customer and subscription pair through the system transaction runner. Missing or
  conflicting pairs and events carrying a connected account or separate authentication
  context have no match. Ordinary billing reads continue to use the tenant transaction runner.
- The quota fence permits monotonic changes and the explicitly enabled return from Team to the
  canonical Free allowance of five seats and 2,000,000,000 bytes. Billing requires the bound
  subscription to be canceled on a current Stripe read. The Team price allowlist governs paid
  grants. A retired price or an altered item list on the canceled binding does not prevent the
  return. A scheduled cancellation records its marker and keeps the current Team entitlement
  version. A deferred event has no committed receipt and can be retried.
- A committed Free snapshot is terminal for the old binding. Only a new paid Checkout can
  replace the bound subscription and restore Team.

- One reservation at most per subscription record. While it exists, expired or not, every other
  mutation answers `409 billing.subscription-change-in-progress` before any Stripe call, the
  same request answers `409 idempotency.request-in-progress` while its holder's lease runs, and
  Stripe subscription events of the organization wait in the inbox (or answer 503).
- The provider key of an owner mutation is `billing_<idempotency record id>`; each Stripe
  request appends its step. A key reused after 24 hours gets a new record, hence a new provider
  key.
- A seat increase applies now with `always_invoice` prorations and drops a scheduled decrease. A
  decrease adds or replaces the schedule phase that starts at the renewal, without proration,
  with the greater of the requested quantity and the seats in use. The current quantity removes
  a scheduled decrease. A quantity below the active seats Organization reports is refused.
- Seat coverage (`Seat coverage` of the internal contract): Billing never bills a Team period for
  fewer seats than Organization reports active. Every recovery pass, and right after a settled
  Checkout, it reads the active seats of a bounded page of Team records (cursor that wraps
  around, renewals first) and, through the mutation protocol with the system actor: sets the
  period after an applied decrease to the greater of the requested quantity and the active seats,
  prorated from its start (raise or credit); raises the quantity to the seats in use, prorated
  from the start of the period (`seats-increased`); and moves a pending decrease's renewal phase
  to the greater of the request and the seats in use (`seat-decrease-adjusted`). The renewal floor
  is kept while the period is past due, unpaid or paused, and dropped only once an active or
  trialing period was checked. It belongs to the renewal it was recorded for: an owner's seat or
  plan change, a seat increase read from Stripe, a later period or the end of the subscription
  drops it, and a new subscription never inherits it.
- On Team the seat limit is the billed quantity with the Free seats as floor until
  `BILLING_SEAT_DECREASE_ENABLED`, then the quantity itself; a lower Team limit is published only
  with that flag.

## Transactions

Subscription mutations reserve the record in one tenant transaction, call Stripe outside any
transaction with a 30-second timeout under a three-minute lease, never start a call with less
than 35 seconds of lease left, then commit the record, the entitlement when the seats grew, both
events and the stored response under the record lock only while their generation still holds the
reservation. A definite Stripe refusal can follow a successful step (a schedule released or
created), so Billing reads the subscription and its schedule back, commits what Stripe shows
(seats move the entitlement and `subscription.changed.v1` through the quota fence, exactly as a
committed change; a refused fence keeps the reservation), then resolves the reservation and fails
the request; without that read the reservation stays
for recovery. An uncertain outcome keeps it and answers 503. A retry with the same key after the lease expired,
or the recovery worker every 30 seconds, claims it (generation plus one, renewed lease), resends
within 23 hours of its creation and otherwise commits only what a Stripe read proves.
A reconciled Stripe subscription event also commits the record it reads, with a v2 event from
the system actor; a settled Checkout starts the record (`subscribed`) with the owner as actor.

Provider reads happen outside the tenant transaction. Settlement locks and rechecks the binding.
The entitlement snapshot and event receipt commit together with the writes required by the fence.
An unsuccessful settlement rolls back those changes together.
Settlement takes the organization entitlement lock before the binding row. Entitlement
readers take the shared lock so Usage can confirm threshold events under the same limits
until its transaction commits, including before the first snapshot exists.

The webhook admission adapter verifies the Stripe signature and the configured mode before
global resolution. With inbox admission enabled, an exact active Stripe subscription binding
or a Checkout reservation with matching signed references establishes the tenant. A durable
insert commits before 204. Checkout deliveries without matching references still use the
canonical synchronous path. A worker claims one due event at a time, with a 60-second lease,
and releases the database transaction before Stripe reads. At each attempt, it re-resolves
the binding or reservation and reconciles only within the admitted tenant. The existing
settlement receipt makes a replay safe after a crash between settlement and inbox completion.
When a Checkout replaces a subscription, pending work for the old subscription finishes
without modifying the entitlement once the tenant's current binding proves the same customer.
A tenant-scoped lease check guards status changes. Pending work survives failures and retries
at bounded intervals up to 15 minutes without discarding work. Warnings report failed stages,
attempt counts, age and a digest for correlation. The endpoint never stores raw provider deliveries.

## Decisions

- `BILLING_NEW_FREE_LIMITS_ENABLED` (default false) moves the Free allowance from five seats and
  2,000,000,000 bytes to ten seats and 5,000,000,000 bytes. Every return to Free then commits the
  current allowance at the next entitlement version, and `MigrateFreeEntitlement` (run by Usage's
  worker over enrolled organizations) commits it at the next version for every organization still
  on the former limits, the version-zero baseline included, with `subscription.changed.v1` and,
  for an organization with a record, `subscription.changed.v2` (`reconciled`, system actor). An
  organization that never paid keeps record version zero, so it gets v1 only. Version zero itself
  stays the legacy baseline. Enable it only once organization-service and storage-service accept a
  Free snapshot with the current limits. The flag decides only what a new commit writes: a Free
  snapshot carrying either allowance stays valid when the flag is turned off again. A new Checkout
  accepts both, settlement grants at least the Free seat limit the Team purchase replaces, a
  repeated cancellation leaves a Free snapshot unchanged, and while seat decreases are disabled a
  Team limit that took over the larger Free allowance keeps it in reconciliation and mutations.

- The Stripe SDK verifies signatures locally. The webhook adapter receives the active endpoint
  secrets and uses the SDK's five-minute tolerance with the server clock.
- Stripe settlement defaults to disabled. Activation needs trusted Checkout binding creation,
  production readiness of both quota owners and configured Stripe credentials and Team prices.
  The local mode defaults to `test`. Two endpoint signing keys can coexist during rotation.
  Subscription deliveries never create bindings.
- `BILLING_STRIPE_FREE_RETURN_ENABLED` defaults to false and requires Stripe settlement. Enable
  it after all Organization and Storage consumers can apply the lower versioned limits under
  their respective admission locks. Existing members and verified attachments are retained.
  New admissions use the Free limits once each service has applied the event.
- `BILLING_STRIPE_WEBHOOK_INBOX_ENABLED` defaults to false. Apply the additive migration and use
  a worker-capable binary before enabling admission. To return to synchronous admission,
  disable the inbox flag and keep settlement enabled so the worker drains acknowledged work.
  Empty the pending inbox before returning to a binary without the worker or switching Stripe
  account or mode. Rows with a null `finished_at` are still pending.
- Linked invoice reads require an invoice cursor key and a Stripe API key for the same mode.
  Billing rechecks the customer binding after reading Stripe. The cursor key is configured
  independently of webhook verification and rekeying invalidates existing invoice cursors.
- Checkout leases fence concurrent attempts and recoveries after an uncertain provider call.
  A Checkout with a saved provider request stays exclusive until Billing can prove its
  outcome. A Stripe validation error identifying a missing line-item price can resolve only
  the first dispatch, with its exact unexpired lease and unchanged reservation version.
  Billing keeps the resolved idempotency record and accepts a fresh key once the price is fixed.
  A failed retry or any other provider error keeps the reservation exclusive until reconciliation.
  Provider I/O stays outside reservation and resolution transactions.
- Checkout creation requires a signed `GET /internal/v1/billing-active-seats` response from
  Organization and charges the current number of active billable seats. Team admission capacity
  is at least the Free seat limit.
  Creation refuses a lower effective quota than the committed quota. A paid session matching
  its reservation records the initial binding, entitlement, receipt and outbox fact in one
  tenant transaction.
- With returns to Free enabled, an organization with a committed Free snapshot can start a new
  Checkout on its bound Stripe customer, preserving invoice history. Settlement updates the
  subscription and binding revision together with the entitlement and retains previous receipts.
  Before sending any new request, Billing commits its exact Stripe parameters, including an
  absolute two-hour expiration and the bound customer when applicable. Every POST uses those
  same parameters and idempotency key. The database and adapter
  stop sending POSTs before the expiration gets too close to Stripe's minimum lifetime. A
  changed Stripe credential allows only read-only recovery for existing reservations.
- A retry can read the saved Stripe session ID or locate a unique matching provider reference
  through a bounded list followed by a canonical read. A verified open URL can be returned
  only to the original actor and idempotency key. A paid session goes through the same
  settlement transaction as a webhook. A verified expired session with no payment or
  subscription can release the reservation. A missing, pending or ambiguous response keeps it
  reserved. Historical requests without a stored expiration use read-only recovery.
- Older Checkout dispatchers predate the immutable deadline. Stop them before enabling the
  new path. The additive schema remains readable by the previous binary. Keep Checkout
  creation disabled if reverting to that binary while newer reservations remain open.
- Before reverting to a binary that predates the persisted Checkout customer, disable new
  returns and new Checkout creation, then resolve every outstanding Checkout that reuses a
  customer with the current settlement worker. The earlier binary cannot settle these
  reservations. Keep consumers that support the Free snapshot in place for in-flight
  entitlement events.

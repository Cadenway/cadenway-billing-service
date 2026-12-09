# Usage

## Purpose

Measures billed seats, guests and storage bytes, and counts public API calls and automation runs per
UTC calendar month. Its domain checks prospective usage against a
supplied limit and detects when observed usage crosses the notification threshold. Organization owns
memberships, Storage owns attachments, the API gateway meters API calls and Automation records
executions.

## Public entry points

| Entry point                               | Consumers          |
| ----------------------------------------- | ------------------ |
| `usage.module`                            | `sales`, `erasure` |
| `public/usage/get-measured-usage`         | `sales`            |
| `public/erasure/erase-organization-usage` | `erasure`          |

## Owned tables

- `usage_organizations` serializes projection writes per organization and records generation pointers
  and quota notification versions.
- `usage_generations` holds the measured totals, source cursors and durable catch-up checkpoint for
  each generation.
- `usage_observations` records the latest contribution or terminal version of each membership or
  attachment per generation. Its foreign key scopes the row to the same organization.
- `usage_threshold_intents` holds the latest pending threshold crossing per organization and
  metric, scoped to the generation that observed the crossing.
- `usage_period_counters` holds the API calls and automation runs counted per organization, metric,
  UTC month (`period_start`, midnight UTC on the first day) and metering generation
  (`generation_start`), with a version bumped by each increment. No row is deleted when a new
  generation starts.
- `usage_monthly_thresholds` holds each 80% crossing of an organization's monthly metric, one row
  per UTC month and `limited` allowance: the generation of the counter that crossed and a quota
  version unique per organization and metric. A row stays pending until it is confirmed
  (`confirmed_at`) and is then kept; failed confirmations count `attempts` and postpone
  `next_attempt_at`.
- `usage_metering_starts` holds, per metric, the current metering generation: the broker creation
  time of the durable that delivers it (`consumer_created_at`) and the same instant, to the
  millisecond, as the generation start (`started_at`).
  It carries no organization data and, like the kit's `processed_events`, has no row-level security.

The additive migrations enable and force row-level security for each tenant table. Observation
writes verify the current generation pointers under the organization lock before using them.

## API

`GET /internal/v1/billing/subscription` accepts a gateway token with a user actor and a verified
organization. The gateway proves that the user is an active owner. The endpoint reads the
current ready projection when usage ingestion is enabled and a bounded JetStream sample confirms
continuity against the selected generation's checkpoint. This sample also checks that the terminal
delivery latch is clear and its creation time and last sequence match the certified generation. It pairs measured usage with the effective plan and both limits from one
Payments entitlement snapshot. Otherwise it returns `503 billing.unavailable`.
All responses use `Cache-Control: private, no-store`.

`GET /internal/v1/billing/subscription/details` (`getBillingSubscriptionDetailsInternal`) adds the
seats in use from the same verified projection to the Payments details and returns the record
version as `ETag`. `PUT /internal/v1/billing/subscription/scheduled-plan-change`
(`scheduleBillingPlanChangeInternal`) supplies the measured attachment bytes to the Payments
return to Free, which reads the active seats from Organization and refuses usage above the Free
limits. Both answer `503 billing.unavailable` without a verified usage baseline.

With `BILLING_NEW_FREE_LIMITS_ENABLED`, a worker walks `usage_organizations` in batches of 50
with a wrapping cursor and calls Payments' `public/subscriptions/migrate-free-entitlement` for
each organization in its tenant scope.

`GET /internal/v1/billing/usage` (`getBillingUsageInternal`) accepts the same gateway token, with the
owner check made by the gateway. It returns the current UTC month, each metric's counter (zero
without a row), the allowance of the current plan from the Payments entitlement and the Plans
catalog, and `measuredSince`, the start of the metric's current generation. Before reading, it
confirms each durable's broker creation time through the kit, reusing a confirmed identity for 30
seconds per metric, and records a later durable as a new generation. One statement then reads each
generation start with the organization's counter of that generation for the month, so
`measuredSince` and `used` come from the same snapshot. It serves only what is
measured now: it answers `503 billing.unavailable` while either metering flag is off, while the
broker cannot confirm a durable, or when the plan cannot be read. Responses use
`Cache-Control: private, no-store`.

`GET /internal/v1/billing/quota-status` (`getBillingQuotaStatusInternal`) accepts a token of
`api-gateway` or `automation-service` with a `system` actor whose ID is the issuer and a verified
organization; `AUTOMATION_SERVICE_INTERNAL_TOKEN_PUBLIC_JWKS` adds automation-service's keys to the
trusted issuers. It reads the same counters and allowances as `getBillingUsageInternal`: a metric is
`exceeded` when its allowance is `limited` and the counter of the current generation for the
current UTC month has reached it; `unlimited` and `contract` allowances are never exceeded. When API
calls are exceeded, `retryAfterSeconds` is the whole seconds until the end of the month, rounded
up, at least 1. A status answers `Cache-Control: private, max-age=60`. It answers
`503 billing.unavailable` with `private, no-store` under the same conditions as
`getBillingUsageInternal`, a metering flag off included; its callers fail open.

## Events emitted

`evt.quota.threshold-reached.v1` records the metric, confirmed used amount, limit and quota
version for Notification. Its outbox row is committed when a covered generation confirms the
crossing after retained events have been acknowledged.

With `BILLING_QUOTA_THRESHOLD_V2_ENABLED`, `evt.quota.threshold-reached.v2` is published too. For
seats and storage, the same confirmation appends v1 and its v2 twin in one transaction, with the
same `version`, `occurredAt`, `used` and `limit` and `periodStart: null`. For `api-calls` and
`automation-runs`, only v2 exists: it carries the counter of the month, the `limited` allowance
recorded with the crossing and the month's start as `periodStart`. With the flag off, only v1 is
published and no monthly crossing is recorded.

## Events consumed

The retained durables consume organization creation, member joins, role changes and removals,
and file uploads and deletions. Organization creation enrolls the tenant. The other five consumers
apply versioned observations to the current generations.

With `BILLING_API_USAGE_METERING_ENABLED`, the durable `billing-service__count-api-usage` sums the
`calls` of `evt.api-usage.recorded.v1` into the UTC month of `windowStart`. With
`BILLING_AUTOMATION_RUN_METERING_ENABLED`, `billing-service__count-automation-runs` counts one run per
`evt.automation.executed.v1` in the UTC month of `occurredAt`. An event is counted only when that
instant is at or after the start of the metric's current generation, and into that generation;
earlier events, such as those a new durable replays from the start of the retained stream, are
acknowledged without being counted. An event
delivered before its metric's start is recorded is refused and redelivered. A disabled flag never
starts its consumer. They are not in the rebuild advisory set: a monthly flow cannot be rebuilt from source pages.

`used` is a lower bound for both metrics (`BillingMonthlyUsage.used`), automation runs included. An
event whose delivery is terminated or dead-lettered, or that leaves the stream before a durable
delivers it, is never counted, and there is no recovery mechanism.

## Invariants

- Deletion of an organization: once its tombstone exists, every source event of the organization
  (creation, memberships, files, API usage, automation runs) is acknowledged without any change,
  in the receipt transaction under the tombstone lock, and the rebuild never enrolls it again.
  `EraseOrganizationUsage` deletes its observations, threshold intents, monthly counters and
  crossings, generations and finally its enrollment, 500 rows per table and transaction under the
  organization's usage lock.
- An active owner, administrator or member contributes one billed seat. An active guest contributes
  one guest. Pending invitations and removed memberships contribute zero.
- A ready attachment contributes its verified size in bytes. Pending and deleted attachments
  contribute zero.
- Reads require a ready active generation in the signed organization. A candidate continues
  recording observations during a rebuild while measured usage is unavailable.
- Observed usage can exceed the limit. An increase may reach the limit. An increase above the limit
  is refused. Valid reductions and unchanged counts are allowed.
- The threshold fact is produced for a transition from below 80% to at least 80%. A subsequent
  crossing can occur after usage falls below 80% again.
- A monthly counter is incremented once per source event `id` and never decreases. A plan change
  applies the new allowance at once and the month's counter continues; counters never refuse a
  plan change.
- `used` leaves out every unit before `measuredSince`: a counted event's instant is at or after it.
- `measuredSince` is the start of the metric's current generation, the broker creation time of its
  durable. It stays while the same durable delivers, including across restarts and while its flag
  is off, because its undelivered messages stay on the stream. A durable deleted and created again,
  or lost with its stream, starts a new generation at its creation time, recorded at start-up or at
  the first read after the identity check expires. The generation only moves forward: an older or
  equal identity, such as a replica's cached one, changes nothing. A pause longer than the stream
  retention also loses events: delete the durable before re-enabling so that a new generation starts.
- No counter is deleted. `used` is the counter of the current generation; earlier generations'
  rows stay in the table and are not served.
- A monthly crossing is an increment that moves the counter of a month from below 80% of a
  `limited` allowance of the current plan to at least 80%. A month crosses once per allowance: a
  crossing at an allowance already recorded for the month, pending or published, changes nothing,
  so a new generation restarting the counter does not cross again. A plan change that raises the
  allowance above the counter lets the month cross again at the new allowance, as a new row with a
  higher version; a pending crossing is never replaced, so each is published. The next month
  starts from zero and crosses again.
- The crossings of an organization's metric are published in version order: a crossing is
  confirmed only once no lower version of the metric is pending.
- A pending monthly crossing is confirmed against the counter of its own month and generation and
  the allowance recorded with it, never against the current month or plan, even after the month
  has rolled over.

## Transactions

`RecordUsageObservation` joins the event receipt transaction when called by a kit consumer. The
Drizzle unit of work locks the organization before changing observations and totals in the current
generations and recording an intent against the effective Payments limits. The worker checks
delivery continuity after acknowledgements, then uses the same tenant lock to confirm the exact
active generation and version and reads the current Payments limits. It commits the outbox event
and removes the intent together. A changed generation, a changed metric limit or a current total
below the threshold cancels publication. Candidate updates and failed writes do not create an alert.

The rebuild worker reads signed roster, membership and attachment pages outside transactions.
An organization lock serializes each page, invalidation and promotion. The persisted generation
and its version fence replay or concurrent updates. Each page uses at most one query to read its
existing observations and one upsert to write accepted observations before advancing the cursor.
Promotion requires both scans to finish, JetStream to confirm continuity for all six consumers, and identical clear advisory latch observations before and after the rebuild. A changed latch identity or sequence invalidates the affected generation, even after an advisory is purged. Unknown latch state delays certification and reads without invalidating a generation. Legacy generations without latch evidence are rebuilt. The evidence lives in its own `usage_generations` columns, `start_advisory` for a candidate's start and `certified_advisory` for a promoted generation, outside the JSON checkpoint, so a previous release rewriting that checkpoint during a rollout keeps it; a generation that release promotes has none and is rebuilt once.
An unavailable source or broker leaves the tenant eligible for a later retry.

`RecordMonthlyUsage` joins the kit's receipt transaction in the event's tenant: it takes a shared
lock on the metric's start, compares the event with it and upserts the counter, so the processed id
and the increment commit together and a redelivery adds nothing. `StartMonthlyMetering` runs after
the durable is registered, so a failed registration leaves no start. Starting, and the identity
check of each read, record a generation with one conditional update that takes the row lock and
only accepts a strictly later creation time. An increment holding the shared lock commits into the
previous generation first; a later one waits and counts into the new generation.

With threshold v2, `RecordMonthlyUsage` also reads the allowance of the current plan in the receipt
transaction and records the pending crossing there, so a redelivered event records nothing twice.
The next quota version is the highest of the organization and metric plus one; two crossings of
different months committing at once collide on the unique version and the later event is
redelivered. A worker in each replica lists every 5 seconds, in a system transaction, up to 50 due
pending crossings by `next_attempt_at`, each without a lower pending version of its metric. It
confirms each alone in its organization's transaction: it locks the row, reads the counter,
appends v2 and marks the row confirmed together, or removes the row when the counter is below the
threshold. Replicas serialize on the row lock, so a crossing is published once. A failed
confirmation rolls back, then a separate transaction counts the attempt and postpones the row by 10
seconds doubling up to one hour, so failing crossings never hold back newer ones; the worker logs
the organization id, metric, version and error class only. A failing crossing does hold back the
later versions of its own metric. Pending rows left while the flag is off are confirmed once it is
on again.

## Decisions

- The notification threshold follows Organization › Quotas and usage in the application mockup.
- Storage uses the verified size when an attachment becomes ready, so reservations do not increment
  measured storage usage.
- `measuredSince` is per deployment, not per organization: an organization created later was counted
  from its first event.
- The generation start is a broker fact, the durable's creation time, not the time Billing noticed it.
  An event a recreated durable delivers before its generation is recorded is counted into the
  previous generation and is not shown in the new one. The count stays a lower bound and nothing is
  erased.
- Monthly crossings are kept after confirmation too, to hold the one-crossing-per-month-and-allowance
  rule across generations; a few rows per organization, metric and month stay small.
- The quota status shares the read path of `getBillingUsageInternal` rather than a cache of its
  own: the callers keep a status for 30 to 60 seconds, which bounds the read rate.
- A metric that is not measured now answers `503` rather than stale counters or a zero count with an
  invented `measuredSince`: the contract returns 503 when the counters are unavailable.

# Tombstones

## Purpose

Keeps a tombstone of every organization deleted for good, which Billing learns from
`organization.deleted.v1` or recovers from organization-service's export, and the progress of the
erasure of its Billing rows. Every other Billing module checks it before writing rows of an
organization or acting on a Stripe delivery. It does not erase anything itself: the Erasure module
drives the erasure and each module erases its own tables.

## Public entry points

| Entry point                                       | Consumers                               |
| ------------------------------------------------- | --------------------------------------- |
| `tombstones.module`                               | `payments`, `usage`, `sales`, `erasure` |
| `public/tombstones/check-organization-deleted`    | `payments`, `usage`, `sales`            |
| `public/tombstones/check-deleted-stripe-customer` | `payments`                              |
| `public/tombstones/exclude-organization-writers`  | `payments`                              |
| `public/tombstones/check-deleted-stripe-checkout` | `payments`                              |
| `public/erasure/list-pending-erasures`            | `erasure`                               |
| `public/erasure/record-erased-stripe-references`  | `erasure`                               |
| `public/erasure/complete-organization-erasure`    | `erasure`                               |
| `public/erasure/postpone-organization-erasure`    | `erasure`                               |

## Owned tables

- `organization_tombstones`: one row per deleted organization, never removed: the deletion time,
  its source (`event` with the event id, or `recovery`), the erasure key the Stripe cancellation
  derives its idempotency key from (the event id, or an id Billing generates for a recovered
  deletion), the Stripe customer kept for later deliveries, and the erasure attempts, next due time
  and completion. Forced tenant RLS; system transactions may only read it (the due erasures, the
  customer lookup of a Stripe delivery).
- `organization_tombstone_checkouts`: every Checkout of a deleted organization, by Billing's client
  reference (`checkout_...`) with its Stripe session when known, kept so that a Checkout delivery
  after the erasure of its reservation is acknowledged. Forced tenant RLS, system read only.
- `organization_deletion_recovery`: the cursor of organization-service's export Billing reads
  next, when the current scan started from the first page and when it last reached the end. No
  organization data, no RLS, like `usage_metering_starts`.

Migration `0023_organization_tombstones.sql` creates the tombstones and the recovery row;
`0024_organization_deletion_checkouts.sql` adds the Checkouts of the tombstones and the start of
the current scan. Rollback: the previous binary ignores them; the tombstones must stay for the
deletion to remain final.

## API

None. `GET /internal/v1/deleted-organizations` of organization-service
(`listDeletedOrganizationsInternal`) is read as the `billing-service` system actor, without
organization: organization-service must trust the `billing-service` issuer for it.

## Events emitted

None.

## Events consumed

With `BILLING_ORGANIZATION_DELETION_ENABLED`, the durable
`billing-service__record-organization-deleted` consumes `evt.organization.deleted.v1` from the
start of the stream and records the tombstone in the kit's receipt transaction. Billing consumes
neither `organization.deletion-scheduled.v1` nor `organization.deletion-cancelled.v1`: it does
nothing during the grace period (`asyncapi/organization-service.yaml`, `x-consumers`).

## Invariants

- `organization.deleted.v1` is final whatever Billing applied before: no `deletionSequence` or
  version is compared, a repeated delivery or a recovered deletion of the same organization
  changes nothing, and once the tombstone exists every later event or Stripe delivery of the
  organization is dropped.
- The tombstone is written under an exclusive per-organization advisory lock, and
  `check-organization-deleted` takes the same lock shared in the caller's tenant transaction. A
  writer that checks it before writing either commits before the tombstone, so the erasure removes
  what it wrote, or sees the tombstone: nothing recreates rows of a deleted organization. The
  Payments erasure takes the same lock exclusively (`exclude-organization-writers`) before it
  reads the Checkout reservations and the binding, so no writer that passed its check is in flight.
- Recovery starts only once the consumer is registered, so a deletion committed during a scan
  reaches Billing as an event. The cursor is stored after each recorded page; the end of the
  export keeps the cursor of its last page, which the next pass reads again. A cursor
  organization-service refuses (`400 request.invalid`) restarts the scan from the first page, and
  a full scan from the first page starts again every day.
- The erasure of recorded tombstones runs on its own schedule, whatever the export answers.
- An erasure is never abandoned: a deferred or failed attempt is postponed by 30 seconds doubling
  up to one hour.

## Transactions

`RecordOrganizationDeletion` and `CheckOrganizationDeleted` join the caller's tenant transaction
(the receipt transaction of a consumer, or a unit of work of another module). The export is read
outside any transaction, then each tombstone is recorded in its organization's tenant
transaction and the cursor in a system transaction. The erasure ledger lists due erasures in a
read-only system transaction and updates a tombstone in its tenant transaction.

## Decisions

- The recovery runs at start-up and every ten minutes in every replica (one minute after a
  failure), 20 pages of 100 per pass; replicas reading the same page record each tombstone once.
- The Stripe customer is kept on the tombstone after the erasure: a Stripe identifier is no
  personal data, and without it a delivery for the erased binding would answer 503 and be retried
  by Stripe for days, where the contract acknowledges and ignores it.

# Erasure

## Purpose

Carries out Billing's final side effects of `organization.deleted.v1`
(`openapi/internal/billing-service.yaml`, "Deletion of an organization"): the end of the open
Checkout sessions and the cancellation of the Stripe subscriptions, then the erasure of the rows of every Billing module, in resumable batches.
It owns no table and no rule of the modules it drives: each module cancels or erases its own data
through its public entry.

## Public entry points

None. Only the root module imports this one.

## Owned tables

None. The progress lives on the tombstones of the Tombstones module. It erases the organization's
rows of the kit tables `idempotency_keys` and `event_versions`, which the Platform module declares.

## API

None.

## Events emitted

None. No event is emitted per erased row.

## Events consumed

None. The Tombstones module consumes `organization.deleted.v1`.

## Invariants

- The open Checkout sessions are expired and every subscription, a Checkout's completed meanwhile
  included, is cancelled before any row is erased; the Stripe customer and every Checkout are kept
  on the tombstone before the binding and the reservations are erased.
- The order is Payments, Usage, Sales, then the kit rows; the erasure is complete only when every
  module reports no row left, and the tombstone stays.
- Every step is idempotent: an attempt interrupted anywhere resumes from what remains, and two
  replicas erasing the same organization delete disjoint or already deleted rows.

## Transactions

None of its own beyond the kit rows: each step runs in the deleted organization's tenant
transactions, opened by the module that owns the rows, as the `billing-service` system actor. The
Stripe cancellation runs outside any transaction.

## Decisions

- `BILLING_ORGANIZATION_DELETION_ENABLED` (default false) starts the worker: every 15 seconds in
  every replica, up to 10 due organizations per pass, up to 200 batches of 500 rows per module and
  attempt. A deferred attempt (an unresolved subscription mutation, Stripe unavailable or not
  configured, a subscription Stripe does not show ended) is postponed by the Tombstones module.
- `outbox_events` rows of the organization are left to the relay, which purges sent rows after 7
  days.

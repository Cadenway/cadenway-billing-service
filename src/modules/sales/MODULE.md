# Sales

## Purpose

Records the Enterprise sales requests owners send from Organisation › Facturation and hands them
to notification-service through a restricted event. It does not send e-mail nor keep a CRM.

## Public entry points

| Entry point                                        | Consumers |
| -------------------------------------------------- | --------- |
| `sales.module`                                     | `erasure` |
| `public/erasure/erase-organization-sales-requests` | `erasure` |

## Owned tables

- `sales_requests` holds each request: requester, plan, team size, message, contact and
  requester addresses, current plan, billed seats, seats in use, the id of its event, when it
  was submitted, published and erased.
- `sales_request_keys` holds the idempotency record of each owner key: body digest, a two-minute
  lease with its token while the request runs, and the answer replayed for 24 hours. Recording,
  refusing or releasing requires the caller's unexpired lease token, so a stale caller whose key a
  retry took over records nothing.

Migration `0017_sales_request_lease_token.sql` adds the nullable lease token.
Migration `0015_sales_requests.sql` creates both tables with forced tenant RLS; system
transactions may read and update `sales_requests` for the erasure. Rollback: the previous binary
ignores both tables.

## API

`POST /internal/v1/billing/sales-requests` (`submitBillingSalesRequestInternal`) takes a Gateway
user token and `Idempotency-Key`. The key is checked first (replay, `422 idempotency.key-reused`,
`409 idempotency.request-in-progress`); a new key answers the organization's request of the last
7 days, recorded for the key. Otherwise Billing reads the requester's verified address from
identity-service (`getVerifiedEmailInternal`, issuer `billing-service`) and the committed plan,
billed seats and measured seats in use outside any transaction, then records the request and its
event in one tenant transaction and answers `202`. Without an address and without
`contactEmail` it answers `409 billing.contact-email-required`; when Identity, the committed
state or the usage baseline cannot answer, `503 billing.unavailable`. Disabled unless
`BILLING_SALES_REQUESTS_ENABLED`.

## Events emitted

`sales-request.submitted.v1`, restricted: published on `restricted.sales-request.submitted.v1`
to `EVENTS_RESTRICTED` for notification-service only, with the owner as actor. The kit redacts
the outbox row once sent. Nothing logs its payload.

## Events consumed

None.

## Invariants

- `EraseOrganizationSalesRequests` deletes the whole requests and idempotency records of an
  organization deleted for good, 500 rows per table and transaction. Every writing transaction of
  a sales request checks the tombstone first, under the shared deletion lock, and writes nothing
  for a deleted organization (`503 billing.unavailable`).
- At most one request per organization publishes an event in any 7 days; the 7-day rule is
  checked again under the organization's lock in the recording transaction.
- The message and both addresses stay until the relay has published the event, then 30 days
  more; an hourly system pass records the publication time from the outbox row (or the time it
  notices a purged, hence sent, row) and erases them in batches. The request itself stays.

## Transactions

Identity, Payments and Usage are read between two tenant transactions: the first holds the key,
the second records the request, the outbox event and the answer. A failure releases the key.

## Decisions

- The module reads the kit's `outbox_events` row of its own event only to learn when it was sent.
- `BILLING_SALES_REQUESTS_ENABLED` lists the event as restricted in the messaging module; the
  `billing` NATS user needs publish on `restricted.sales-request.submitted.v1` and stream info of
  `EVENTS_RESTRICTED` from cadenway-ops first, and identity-service must trust the
  `billing-service` issuer for `getVerifiedEmailInternal`.

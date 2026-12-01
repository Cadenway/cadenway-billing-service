# Plans

## Purpose

Defines the plans Billing offers: the catalog of published limits and feature keys, the Team
prices read from Stripe, and the Free limits committed as an entitlement. Usage owns the
measurement of quota consumption; Payments owns the subscriptions.

## Public entry points

| Entry point                         | Consumers           |
| ----------------------------------- | ------------------- |
| `plans.module`                      | `payments`, `usage` |
| `public/limits/get-free-plan`       | `payments`, `usage` |
| `public/catalog/resolve-team-price` | `payments`          |

## Owned tables

None.

## API

`GET /internal/v1/billing/plans` (`listBillingPlansInternal`) accepts a Gateway token with a user
actor; an organization claim is accepted and ignored. It returns Free, Team and Enterprise with
the limits and features of the contract catalog. Team lists one active Stripe Price per interval,
read from `BILLING_STRIPE_TEAM_MONTHLY_PRICE_ID`, `BILLING_STRIPE_TEAM_YEARLY_PRICE_ID` and
`BILLING_STRIPE_CHECKOUT_PRICE_ID`; `defaultCheckoutInterval` is the interval of the Checkout
price. A 200 carries `Cache-Control: private, max-age=300`; errors carry `private, no-store`.
A price Stripe cannot establish answers `503 billing.unavailable`.

## Events emitted

None.

## Events consumed

None.

## Invariants

- The committed Free entitlement includes five billed seats and 2,000,000,000 bytes of storage
  until the Free limits migration is enabled. The catalog publishes the current Free allowance of
  ten seats and 5,000,000,000 bytes.
- Guest memberships are tracked separately from billed seats.
- A Stripe Price is offered only when it is active, recurring, licensed, billed per unit every
  single month or year and in the configured Stripe mode. Its identifier is never returned.
- Where two offered prices share an interval, the Checkout price wins, then the first configured.
- The monthly display amount of a yearly price is the yearly amount divided by twelve, rounded
  half up to a whole minor unit.

## Transactions

None. Price reads happen outside any database transaction with a five-second Stripe timeout.

## Decisions

- The catalog limits and features are the `AtelierNordCatalog` example of
  `components/billing-plans.yaml` (contracts 0.52.0), which keeps the value more favorable to the
  organization where Organisation › Facturation and the Tarifs section differ.
- One reader per process caches each price for five minutes, the browser lifetime of the catalog,
  and serves a value read within the last hour when Stripe cannot answer.
- Storage limits use decimal bytes, with one gigabyte equal to 1,000,000,000 bytes.

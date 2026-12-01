import { remainingBudgetMs } from '@cadenway/nest-common';
import { assertNoActiveTransaction } from '@cadenway/nest-common/database';
import Stripe from 'stripe';
import { z } from 'zod';

import type { StripeSubscriptionParts } from '../../../application/models/subscriptions/stripe-subscription-parts.model.js';
import type { SubscriptionDetailsProvider } from '../../../application/ports/outbound/providers/subscriptions/subscription-details-provider.port.js';

const maximumTimeoutMs = 5_000;
const nullableText = (max: number) => z.string().max(max).nullable().optional();
const timestamp = z.number().int().positive();

const paymentMethod = z.object({
  object: z.literal('payment_method'),
  type: z.string(),
  card: z
    .object({
      brand: z.string().max(40).nullable().optional(),
      last4: z
        .string()
        .regex(/^[0-9]{4}$/u)
        .nullable()
        .optional(),
      exp_month: z.number().int().min(1).max(12).nullable().optional(),
      exp_year: z.number().int().min(2000).max(2200).nullable().optional(),
    })
    .nullable()
    .optional(),
  sepa_debit: z
    .object({
      last4: z
        .string()
        .regex(/^[0-9]{4}$/u)
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
});

const subscription = z.object({
  object: z.literal('subscription'),
  livemode: z.boolean(),
  default_payment_method: z.union([z.string(), paymentMethod]).nullable(),
  items: z.object({
    has_more: z.literal(false),
    data: z.tuple([
      z.object({
        current_period_start: timestamp,
        current_period_end: timestamp,
        price: z.object({
          currency: z.string().regex(/^[a-z]{3}$/u),
          unit_amount: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
          tax_behavior: z.string().nullable().optional(),
          recurring: z.object({ interval: z.string() }),
        }),
      }),
    ]),
  }),
});

const invoice = z.object({
  object: z.literal('invoice'),
  total: z.number().int().min(-Number.MAX_SAFE_INTEGER).max(Number.MAX_SAFE_INTEGER),
  currency: z.string().regex(/^[a-z]{3}$/u),
  billing_reason: z.string().nullable().optional(),
  next_payment_attempt: timestamp.nullable().optional(),
  period_end: timestamp,
});

const customer = z.object({
  object: z.literal('customer'),
  livemode: z.boolean(),
  deleted: z.literal(false).optional(),
  name: nullableText(256),
  email: nullableText(512),
  address: z
    .object({
      line1: nullableText(200),
      line2: nullableText(200),
      postal_code: nullableText(20),
      city: nullableText(200),
      state: nullableText(200),
      country: z
        .string()
        .regex(/^[A-Z]{2}$/u)
        .nullable()
        .optional(),
    })
    .nullable()
    .optional(),
  invoice_settings: z
    .object({ default_payment_method: z.union([z.string(), paymentMethod]).nullable().optional() })
    .optional(),
  tax_ids: z
    .object({
      data: z.array(z.object({ type: z.string().max(40), value: z.string().max(100) })).max(10),
    })
    .optional(),
});

type PaymentMethod = z.output<typeof paymentMethod>;

/**
 * Reads the Stripe parts of the subscription details in parallel, each within the route budget
 * and at most five seconds, without retries. A failed or malformed read leaves its parts `null`
 * and listed in `partial`; Stripe identifiers never leave this adapter.
 */
export function createStripeSubscriptionDetailsProvider(
  apiKey: string,
  liveMode: boolean,
): SubscriptionDetailsProvider {
  const stripe = new Stripe(apiKey, {
    timeout: maximumTimeoutMs,
    maxNetworkRetries: 0,
    telemetry: false,
  });
  const options = (): Stripe.RequestOptions => ({
    timeout: Math.max(1, Math.min(maximumTimeoutMs, remainingBudgetMs() ?? maximumTimeoutMs)),
  });

  return {
    async read({ customerId, subscriptionId }) {
      assertNoActiveTransaction();
      const [current, upcoming, owner] = await Promise.allSettled([
        subscriptionId === null
          ? Promise.resolve(null)
          : stripe.subscriptions
              .retrieve(subscriptionId, { expand: ['default_payment_method'] }, options())
              .then((value) => subscription.parse(value)),
        subscriptionId === null
          ? Promise.resolve(null)
          : stripe.invoices
              .createPreview({ subscription: subscriptionId }, options())
              .then((value) => invoice.parse(value)),
        customerId === null
          ? Promise.resolve(null)
          : stripe.customers
              .retrieve(
                customerId,
                { expand: ['invoice_settings.default_payment_method', 'tax_ids'] },
                options(),
              )
              .then((value) => customer.parse(value)),
      ]);
      const partial: StripeSubscriptionParts['partial'][number][] = [];
      let price: StripeSubscriptionParts['price'] = null;
      let billingPeriod: StripeSubscriptionParts['billingPeriod'] = null;
      let subscriptionMethod: PaymentMethod | null | undefined;
      // Without the subscription read, its own default payment method is unknown, so the
      // customer's default cannot stand in for it.
      let subscriptionRead = subscriptionId === null;
      if (
        current.status === 'fulfilled' &&
        current.value !== null &&
        current.value.livemode === liveMode
      ) {
        const [seat] = current.value.items.data;
        price = {
          interval: seat.price.recurring.interval,
          unitAmountMinorUnits: seat.price.unit_amount,
          currency: seat.price.currency.toUpperCase(),
          taxBehavior: seat.price.tax_behavior ?? 'unspecified',
        };
        billingPeriod = {
          start: new Date(seat.current_period_start * 1000).toISOString(),
          end: new Date(seat.current_period_end * 1000).toISOString(),
        };
        const method = current.value.default_payment_method;
        subscriptionMethod = typeof method === 'string' ? undefined : method;
        subscriptionRead = true;
      } else if (subscriptionId !== null) {
        partial.push('price', 'billingPeriod');
      }

      let upcomingInvoice: StripeSubscriptionParts['upcomingInvoice'] = null;
      if (upcoming.status === 'fulfilled') {
        upcomingInvoice =
          upcoming.value === null
            ? null
            : {
                totalMinorUnits: upcoming.value.total,
                currency: upcoming.value.currency.toUpperCase(),
                issuesAt: new Date(
                  (upcoming.value.next_payment_attempt ?? upcoming.value.period_end) * 1000,
                ).toISOString(),
                reason:
                  upcoming.value.billing_reason === 'subscription_update'
                    ? 'seat-adjustment'
                    : 'renewal',
              };
      } else if (!isNothingToInvoice(upcoming.reason)) {
        partial.push('upcomingInvoice');
      }

      let billingContact: StripeSubscriptionParts['billingContact'] = null;
      let paymentMethodPart: StripeSubscriptionParts['paymentMethod'] = null;
      if (
        owner.status === 'fulfilled' &&
        (owner.value === null || owner.value.livemode === liveMode)
      ) {
        const value = owner.value;
        if (value !== null) {
          billingContact = {
            name: value.name ?? null,
            email: value.email ?? null,
            address:
              value.address == null
                ? null
                : {
                    line1: value.address.line1 ?? null,
                    line2: value.address.line2 ?? null,
                    postalCode: value.address.postal_code ?? null,
                    city: value.address.city ?? null,
                    state: value.address.state ?? null,
                    country: value.address.country ?? null,
                  },
            taxIds:
              value.tax_ids?.data.map(({ type, value: taxId }) => ({ type, value: taxId })) ?? [],
          };
          if (subscriptionRead) {
            const fallback = value.invoice_settings?.default_payment_method;
            const method =
              subscriptionMethod ?? (typeof fallback === 'string' ? undefined : fallback);
            paymentMethodPart = method == null ? null : summarize(method);
          } else {
            partial.push('paymentMethod');
          }
        }
      } else if (customerId !== null) {
        partial.push('paymentMethod', 'billingContact');
      }

      return {
        price,
        billingPeriod,
        upcomingInvoice,
        paymentMethod: paymentMethodPart,
        billingContact,
        partial,
      };
    },
  };
}

/** Summarizes a payment method without its identifiers. */
function summarize(method: PaymentMethod): NonNullable<StripeSubscriptionParts['paymentMethod']> {
  if (method.type === 'card') {
    return {
      type: 'card',
      brand: method.card?.brand ?? null,
      last4: method.card?.last4 ?? null,
      expiryMonth: method.card?.exp_month ?? null,
      expiryYear: method.card?.exp_year ?? null,
    };
  }
  return {
    type: method.type === 'sepa_debit' ? 'sepa-debit' : 'other',
    brand: null,
    last4: method.type === 'sepa_debit' ? (method.sepa_debit?.last4 ?? null) : null,
    expiryMonth: null,
    expiryYear: null,
  };
}

/** Stripe answers `invoice_upcoming_none` when a subscription has nothing left to invoice. */
function isNothingToInvoice(reason: unknown): boolean {
  return reason instanceof Stripe.errors.StripeError && reason.code === 'invoice_upcoming_none';
}

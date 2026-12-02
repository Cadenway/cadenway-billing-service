import { Module } from '@nestjs/common';

import { PlansModule } from '../plans/plans.module.js';
import { TombstonesModule } from '../tombstones/tombstones.module.js';
import { CancelDeletedOrganizationSubscription } from './application/use-cases/commands/erasure/cancel-deleted-organization-subscription/cancel-deleted-organization-subscription.use-case.js';
import { EraseOrganizationPayments } from './application/use-cases/commands/erasure/erase-organization-payments/erase-organization-payments.use-case.js';
import { MigrateFreeEntitlement } from './application/use-cases/commands/subscriptions/migrate-free-entitlement/migrate-free-entitlement.use-case.js';
import { ScheduleBillingPlanChange } from './application/use-cases/commands/subscriptions/schedule-billing-plan-change/schedule-billing-plan-change.use-case.js';
import { GetBillingEntitlement } from './application/use-cases/queries/subscriptions/get-billing-entitlement/get-billing-entitlement.use-case.js';
import { GetSubscriptionSummary } from './application/use-cases/queries/subscriptions/get-subscription-summary/get-subscription-summary.use-case.js';
import { ReadSubscriptionDetails } from './application/use-cases/queries/subscriptions/read-subscription-details/read-subscription-details.use-case.js';
import {
  activeSeatReaderProvider,
  subscriptionMutationRunnerProvider,
  subscriptionMutationStoreProvider,
} from './composition/providers/adapters/subscriptions/subscription-mutation-runner.provider.js';
import { subscriptionRecordBackfillProvider } from './composition/providers/adapters/subscriptions/subscription-record-backfill.provider.js';
import { stripeWebhookInboxWorkerProvider } from './composition/providers/adapters/webhooks/stripe-webhook-inbox-worker.provider.js';
import { subscriptionMutationRecoveryWorkerProvider } from './composition/providers/adapters/workers/subscription-mutation-recovery-worker.provider.js';
import { reconcileStripeCheckoutProvider } from './composition/providers/use-cases/checkout/reconcile-stripe-checkout.provider.js';
import { startBillingCheckoutProvider } from './composition/providers/use-cases/checkout/start-billing-checkout.provider.js';
import {
  cancelDeletedOrganizationSubscriptionProvider,
  eraseOrganizationPaymentsProvider,
} from './composition/providers/use-cases/erasure/organization-payments-erasure.provider.js';
import { listBillingInvoicesProvider } from './composition/providers/use-cases/invoices/list-billing-invoices.provider.js';
import { admitStripeWebhookProvider } from './composition/providers/use-cases/subscriptions/admit-stripe-webhook.provider.js';
import { getBillingEntitlementProvider } from './composition/providers/use-cases/subscriptions/get-billing-entitlement.provider.js';
import { openBillingPortalProvider } from './composition/providers/use-cases/portal/open-billing-portal.provider.js';
import {
  getSubscriptionSummaryProvider,
  readSubscriptionDetailsProvider,
} from './composition/providers/use-cases/subscriptions/read-subscription-details.provider.js';
import { migrateFreeEntitlementProvider } from './composition/providers/use-cases/subscriptions/migrate-free-entitlement.provider.js';
import { reconcileSeatCoverageProvider } from './composition/providers/use-cases/subscriptions/reconcile-seat-coverage.provider.js';
import { reconcileStripeSubscriptionProvider } from './composition/providers/use-cases/subscriptions/reconcile-stripe-subscription.provider.js';
import {
  cancelBillingPlanChangeProvider,
  cancelBillingSeatChangeProvider,
  scheduleBillingPlanChangeProvider,
  updateBillingSeatsProvider,
} from './composition/providers/use-cases/subscriptions/subscription-mutations.provider.js';
import { BillingCheckoutController } from './presentation/http/controllers/checkout/billing-checkout.controller.js';
import { BillingEntitlementController } from './presentation/http/controllers/entitlement/billing-entitlement.controller.js';
import { BillingInvoicesController } from './presentation/http/controllers/invoices/billing-invoices.controller.js';
import { BillingPortalController } from './presentation/http/controllers/portal/billing-portal.controller.js';
import { BillingScheduledChangesController } from './presentation/http/controllers/subscriptions/billing-scheduled-changes.controller.js';
import { BillingSeatsController } from './presentation/http/controllers/subscriptions/billing-seats.controller.js';
import { StripeWebhookController } from './presentation/http/webhooks/stripe/stripe-webhook.controller.js';

/** Owns the Stripe payment capability and the subscription record. See `MODULE.md`. */
@Module({
  imports: [PlansModule, TombstonesModule],
  controllers: [
    StripeWebhookController,
    BillingCheckoutController,
    BillingEntitlementController,
    BillingInvoicesController,
    BillingSeatsController,
    BillingScheduledChangesController,
    BillingPortalController,
  ],
  providers: [
    admitStripeWebhookProvider,
    getBillingEntitlementProvider,
    listBillingInvoicesProvider,
    startBillingCheckoutProvider,
    reconcileStripeCheckoutProvider,
    reconcileStripeSubscriptionProvider,
    stripeWebhookInboxWorkerProvider,
    readSubscriptionDetailsProvider,
    getSubscriptionSummaryProvider,
    subscriptionMutationStoreProvider,
    subscriptionRecordBackfillProvider,
    subscriptionMutationRunnerProvider,
    activeSeatReaderProvider,
    updateBillingSeatsProvider,
    cancelBillingSeatChangeProvider,
    scheduleBillingPlanChangeProvider,
    cancelBillingPlanChangeProvider,
    subscriptionMutationRecoveryWorkerProvider,
    reconcileSeatCoverageProvider,
    migrateFreeEntitlementProvider,
    openBillingPortalProvider,
    cancelDeletedOrganizationSubscriptionProvider,
    eraseOrganizationPaymentsProvider,
  ],
  exports: [
    GetBillingEntitlement,
    ReadSubscriptionDetails,
    ScheduleBillingPlanChange,
    GetSubscriptionSummary,
    MigrateFreeEntitlement,
    CancelDeletedOrganizationSubscription,
    EraseOrganizationPayments,
  ],
})
export class PaymentsModule {}

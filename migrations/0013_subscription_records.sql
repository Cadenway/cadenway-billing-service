CREATE TABLE "subscription_records" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"version" bigint NOT NULL,
	"plan" text NOT NULL,
	"status" text NOT NULL,
	"price_id" text,
	"price_interval" text,
	"price_unit_amount" bigint,
	"price_currency" text,
	"period_start" timestamp with time zone,
	"period_end" timestamp with time zone,
	"seat_quantity" bigint,
	"schedule_id" text,
	"scheduled_seat_requested" bigint,
	"scheduled_seat_quantity" bigint,
	"scheduled_seat_effective_at" timestamp with time zone,
	"scheduled_plan" text,
	"scheduled_plan_effective_at" timestamp with time zone,
	"reservation_id" uuid,
	"reservation_operation" text,
	"reservation_actor_id" uuid,
	"reservation_request_id" uuid,
	"reservation_target" jsonb,
	"reservation_provider_key" text,
	"reservation_lease_expires_at" timestamp with time zone,
	"reservation_created_at" timestamp with time zone,
	"reservation_generation" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "subscription_records_version_check" CHECK ("subscription_records"."version" between 1 and 9007199254740991),
	CONSTRAINT "subscription_records_plan_check" CHECK ("subscription_records"."plan" in ('free', 'team')),
	CONSTRAINT "subscription_records_status_check" CHECK ("subscription_records"."status" in ('none', 'active', 'trialing', 'past-due', 'unpaid', 'paused', 'incomplete')),
	CONSTRAINT "subscription_records_seat_quantity_check" CHECK ("subscription_records"."seat_quantity" is null or "subscription_records"."seat_quantity" between 1 and 9007199254740991),
	CONSTRAINT "subscription_records_scheduled_seat_check" CHECK (("subscription_records"."scheduled_seat_requested" is null and "subscription_records"."scheduled_seat_quantity" is null
          and "subscription_records"."scheduled_seat_effective_at" is null)
        or ("subscription_records"."scheduled_seat_requested" between 1 and 10000
          and "subscription_records"."scheduled_seat_quantity" >= "subscription_records"."scheduled_seat_requested"
          and "subscription_records"."scheduled_seat_effective_at" is not null)),
	CONSTRAINT "subscription_records_scheduled_plan_check" CHECK (("subscription_records"."scheduled_plan" is null and "subscription_records"."scheduled_plan_effective_at" is null)
        or ("subscription_records"."scheduled_plan" = 'free' and "subscription_records"."scheduled_plan_effective_at" is not null)),
	CONSTRAINT "subscription_records_reservation_check" CHECK (("subscription_records"."reservation_id" is null and "subscription_records"."reservation_operation" is null
          and "subscription_records"."reservation_provider_key" is null and "subscription_records"."reservation_lease_expires_at" is null
          and "subscription_records"."reservation_created_at" is null and "subscription_records"."reservation_target" is null)
        or ("subscription_records"."reservation_id" is not null and "subscription_records"."reservation_operation" is not null
          and "subscription_records"."reservation_provider_key" ~ '^[!-~]{1,255}$'
          and "subscription_records"."reservation_lease_expires_at" is not null
          and "subscription_records"."reservation_created_at" is not null and "subscription_records"."reservation_target" is not null)),
	CONSTRAINT "subscription_records_generation_check" CHECK ("subscription_records"."reservation_generation" between 0 and 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "subscription_records" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "subscription_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"operation" text NOT NULL,
	"key_digest" text NOT NULL,
	"body_digest" text NOT NULL,
	"status" text NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"completed_at" timestamp with time zone,
	CONSTRAINT "subscription_requests_operation_check" CHECK ("subscription_requests"."operation" in ('update-seats', 'cancel-seat-change', 'schedule-plan-change',
        'cancel-plan-change', 'sales-request')),
	CONSTRAINT "subscription_requests_digest_check" CHECK ("subscription_requests"."key_digest" ~ '^[a-f0-9]{64}$' and "subscription_requests"."body_digest" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "subscription_requests_status_check" CHECK (("subscription_requests"."status" = 'pending' and "subscription_requests"."response_status" is null
          and "subscription_requests"."completed_at" is null)
        or ("subscription_requests"."status" in ('completed', 'failed') and "subscription_requests"."response_status" between 200 and 599
          and "subscription_requests"."completed_at" is not null))
);
--> statement-breakpoint
ALTER TABLE "subscription_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "subscription_records_reserved" ON "subscription_records" USING btree ("reservation_lease_expires_at") WHERE "subscription_records"."reservation_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "subscription_requests_key_unique" ON "subscription_requests" USING btree ("organization_id","actor_id","operation","key_digest");--> statement-breakpoint
CREATE POLICY "subscription_records_tenant_isolation" ON "subscription_records" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
CREATE POLICY "subscription_requests_tenant_isolation" ON "subscription_requests" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
ALTER TABLE "subscription_records" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "subscription_requests" FORCE ROW LEVEL SECURITY;

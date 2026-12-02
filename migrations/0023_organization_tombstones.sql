CREATE TABLE "organization_deletion_recovery" (
	"source" text PRIMARY KEY NOT NULL,
	"cursor" text,
	"completed_at" timestamp with time zone,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_deletion_recovery_source_check" CHECK ("organization_deletion_recovery"."source" = 'organization-service'),
	CONSTRAINT "organization_deletion_recovery_cursor_check" CHECK ("organization_deletion_recovery"."cursor" is null or length("organization_deletion_recovery"."cursor") between 1 and 1024)
);
--> statement-breakpoint
CREATE TABLE "organization_tombstones" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"deleted_at" timestamp with time zone NOT NULL,
	"source" text NOT NULL,
	"event_id" uuid,
	"erasure_key" uuid NOT NULL,
	"stripe_customer_id" text,
	"erasure_attempts" integer DEFAULT 0 NOT NULL,
	"next_erasure_at" timestamp with time zone DEFAULT now() NOT NULL,
	"erased_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_tombstones_source_check" CHECK ("organization_tombstones"."source" in ('event', 'recovery')),
	CONSTRAINT "organization_tombstones_event_check" CHECK (("organization_tombstones"."source" = 'event') = ("organization_tombstones"."event_id" is not null)),
	CONSTRAINT "organization_tombstones_stripe_customer_check" CHECK ("organization_tombstones"."stripe_customer_id" is null or "organization_tombstones"."stripe_customer_id" ~ '^cus_[A-Za-z0-9_]{1,250}$'),
	CONSTRAINT "organization_tombstones_attempts_check" CHECK ("organization_tombstones"."erasure_attempts" between 0 and 1000000)
);
--> statement-breakpoint
ALTER TABLE "organization_tombstones" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE INDEX "organization_tombstones_pending_erasure" ON "organization_tombstones" USING btree ("next_erasure_at","organization_id") WHERE "organization_tombstones"."erased_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_tombstones_stripe_customer" ON "organization_tombstones" USING btree ("stripe_customer_id") WHERE "organization_tombstones"."stripe_customer_id" is not null;--> statement-breakpoint
CREATE POLICY "organization_tombstones_tenant_isolation" ON "organization_tombstones" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "organization_tombstones_system_select" ON "organization_tombstones" AS PERMISSIVE FOR SELECT TO public USING (current_setting('app.system_access', true) = 'on');--> statement-breakpoint
-- Drizzle enables RLS but does not force it for table owners.
ALTER TABLE "organization_tombstones" FORCE ROW LEVEL SECURITY;

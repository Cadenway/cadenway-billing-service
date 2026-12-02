CREATE TABLE "organization_tombstone_checkouts" (
	"provider_key" text PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"session_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "organization_tombstone_checkouts_provider_key_check" CHECK ("organization_tombstone_checkouts"."provider_key" ~ '^checkout_[A-Za-z0-9_-]{1,246}$'),
	CONSTRAINT "organization_tombstone_checkouts_session_check" CHECK ("organization_tombstone_checkouts"."session_id" is null or "organization_tombstone_checkouts"."session_id" ~ '^cs_[A-Za-z0-9_]{1,252}$')
);
--> statement-breakpoint
ALTER TABLE "organization_tombstone_checkouts" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "organization_deletion_recovery" ADD COLUMN "scan_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organization_tombstone_checkouts" ADD CONSTRAINT "organization_tombstone_checkouts_tombstone_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organization_tombstones"("organization_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "organization_tombstone_checkouts_session" ON "organization_tombstone_checkouts" USING btree ("session_id") WHERE "organization_tombstone_checkouts"."session_id" is not null;--> statement-breakpoint
CREATE POLICY "organization_tombstone_checkouts_tenant_isolation" ON "organization_tombstone_checkouts" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "organization_tombstone_checkouts_system_select" ON "organization_tombstone_checkouts" AS PERMISSIVE FOR SELECT TO public USING (current_setting('app.system_access', true) = 'on');--> statement-breakpoint
-- Drizzle enables RLS but does not force it for table owners.
ALTER TABLE "organization_tombstone_checkouts" FORCE ROW LEVEL SECURITY;

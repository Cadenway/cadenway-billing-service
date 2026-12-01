CREATE TABLE "sales_request_keys" (
	"organization_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"key_digest" text NOT NULL,
	"body_digest" text NOT NULL,
	"status" text NOT NULL,
	"response_status" integer,
	"response_body" jsonb,
	"lease_expires_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sales_request_keys_digest_check" CHECK ("sales_request_keys"."key_digest" ~ '^[a-f0-9]{64}$' and "sales_request_keys"."body_digest" ~ '^[a-f0-9]{64}$'),
	CONSTRAINT "sales_request_keys_status_check" CHECK (("sales_request_keys"."status" = 'pending' and "sales_request_keys"."lease_expires_at" is not null)
        or ("sales_request_keys"."status" = 'completed' and "sales_request_keys"."response_status" between 200 and 599))
);
--> statement-breakpoint
ALTER TABLE "sales_request_keys" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "sales_requests" (
	"id" uuid PRIMARY KEY NOT NULL,
	"organization_id" uuid NOT NULL,
	"requester_id" uuid NOT NULL,
	"plan" text NOT NULL,
	"team_size" integer,
	"message" text,
	"contact_email" text,
	"requester_email" text,
	"current_plan" text NOT NULL,
	"seat_quantity" bigint,
	"seats_in_use" bigint NOT NULL,
	"event_id" uuid NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	"published_at" timestamp with time zone,
	"erased_at" timestamp with time zone,
	CONSTRAINT "sales_requests_plan_check" CHECK ("sales_requests"."plan" = 'enterprise'),
	CONSTRAINT "sales_requests_current_plan_check" CHECK ("sales_requests"."current_plan" in ('free', 'team')),
	CONSTRAINT "sales_requests_team_size_check" CHECK ("sales_requests"."team_size" is null or "sales_requests"."team_size" between 1 and 1000000),
	CONSTRAINT "sales_requests_message_check" CHECK ("sales_requests"."message" is null or length("sales_requests"."message") between 1 and 2000),
	CONSTRAINT "sales_requests_email_check" CHECK (("sales_requests"."contact_email" is null or length("sales_requests"."contact_email") <= 254)
        and ("sales_requests"."requester_email" is null or length("sales_requests"."requester_email") <= 254)),
	CONSTRAINT "sales_requests_seats_check" CHECK (("sales_requests"."seat_quantity" is null or "sales_requests"."seat_quantity" between 1 and 9007199254740991)
        and "sales_requests"."seats_in_use" between 0 and 9007199254740991),
	CONSTRAINT "sales_requests_erased_check" CHECK ("sales_requests"."erased_at" is null or ("sales_requests"."published_at" is not null and "sales_requests"."message" is null
        and "sales_requests"."contact_email" is null and "sales_requests"."requester_email" is null))
);
--> statement-breakpoint
ALTER TABLE "sales_requests" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "sales_request_keys_unique" ON "sales_request_keys" USING btree ("organization_id","actor_id","key_digest");--> statement-breakpoint
CREATE INDEX "sales_requests_recent" ON "sales_requests" USING btree ("organization_id","submitted_at");--> statement-breakpoint
CREATE INDEX "sales_requests_unpublished" ON "sales_requests" USING btree ("submitted_at") WHERE "sales_requests"."published_at" is null;--> statement-breakpoint
CREATE INDEX "sales_requests_erasable" ON "sales_requests" USING btree ("published_at") WHERE "sales_requests"."erased_at" is null;--> statement-breakpoint
CREATE POLICY "sales_request_keys_tenant_isolation" ON "sales_request_keys" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid) WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid);--> statement-breakpoint
CREATE POLICY "sales_requests_tenant_isolation" ON "sales_requests" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
ALTER TABLE "sales_requests" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "sales_request_keys" FORCE ROW LEVEL SECURITY;

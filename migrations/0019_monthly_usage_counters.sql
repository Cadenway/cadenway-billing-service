CREATE TABLE "usage_metering_starts" (
	"metric" text PRIMARY KEY NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_metering_starts_metric_check" CHECK ("usage_metering_starts"."metric" in ('api-calls', 'automation-runs'))
);
--> statement-breakpoint
CREATE TABLE "usage_period_counters" (
	"organization_id" uuid NOT NULL,
	"metric" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"used" bigint NOT NULL,
	"version" bigint DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_period_counters_organization_id_period_start_metric_pk" PRIMARY KEY("organization_id","period_start","metric"),
	CONSTRAINT "usage_period_counters_metric_check" CHECK ("usage_period_counters"."metric" in ('api-calls', 'automation-runs')),
	CONSTRAINT "usage_period_counters_period_start_check" CHECK ("usage_period_counters"."period_start" = date_trunc('month', "usage_period_counters"."period_start", 'UTC')),
	CONSTRAINT "usage_period_counters_used_check" CHECK ("usage_period_counters"."used" between 0 and 9007199254740991),
	CONSTRAINT "usage_period_counters_version_check" CHECK ("usage_period_counters"."version" between 1 and 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "usage_period_counters" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE POLICY "usage_period_counters_tenant_isolation" ON "usage_period_counters" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
-- Drizzle enables RLS but does not force it for table owners.
ALTER TABLE "usage_period_counters" FORCE ROW LEVEL SECURITY;

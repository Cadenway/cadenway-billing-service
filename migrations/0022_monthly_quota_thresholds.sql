CREATE TABLE "usage_monthly_thresholds" (
	"organization_id" uuid NOT NULL,
	"metric" text NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"quota_limit" bigint NOT NULL,
	"generation_start" timestamp with time zone NOT NULL,
	"event_version" bigint NOT NULL,
	"confirmed_at" timestamp with time zone,
	"attempts" integer DEFAULT 0 NOT NULL,
	"next_attempt_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_monthly_thresholds_organization_id_metric_period_start_quota_limit_pk" PRIMARY KEY("organization_id","metric","period_start","quota_limit"),
	CONSTRAINT "usage_monthly_thresholds_attempts_check" CHECK ("usage_monthly_thresholds"."attempts" >= 0),
	CONSTRAINT "usage_monthly_thresholds_metric_check" CHECK ("usage_monthly_thresholds"."metric" in ('api-calls', 'automation-runs')),
	CONSTRAINT "usage_monthly_thresholds_period_start_check" CHECK ("usage_monthly_thresholds"."period_start" = date_trunc('month', "usage_monthly_thresholds"."period_start", 'UTC')),
	CONSTRAINT "usage_monthly_thresholds_generation_check" CHECK ("usage_monthly_thresholds"."generation_start" < "usage_monthly_thresholds"."period_start" + interval '1 month'),
	CONSTRAINT "usage_monthly_thresholds_quota_limit_check" CHECK ("usage_monthly_thresholds"."quota_limit" between 1 and 9007199254740991),
	CONSTRAINT "usage_monthly_thresholds_event_version_check" CHECK ("usage_monthly_thresholds"."event_version" between 1 and 9007199254740991)
);
--> statement-breakpoint
ALTER TABLE "usage_monthly_thresholds" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE UNIQUE INDEX "usage_monthly_thresholds_event_version_unique" ON "usage_monthly_thresholds" USING btree ("organization_id","metric","event_version");--> statement-breakpoint
CREATE INDEX "usage_monthly_thresholds_pending" ON "usage_monthly_thresholds" USING btree ("next_attempt_at") WHERE "usage_monthly_thresholds"."confirmed_at" is null;--> statement-breakpoint
CREATE POLICY "usage_monthly_thresholds_tenant_isolation" ON "usage_monthly_thresholds" AS PERMISSIVE FOR ALL TO public USING (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on') WITH CHECK (organization_id = nullif(current_setting('app.organization_id', true), '')::uuid or current_setting('app.system_access', true) = 'on');--> statement-breakpoint
-- Drizzle enables RLS but does not force it for table owners.
ALTER TABLE "usage_monthly_thresholds" FORCE ROW LEVEL SECURITY;
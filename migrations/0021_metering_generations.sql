-- usage_period_counters has never been released (unmerged, metering flags default to false), so
-- the new NOT NULL column needs no backfill. The column is added before the key that uses it.
ALTER TABLE "usage_period_counters" DROP CONSTRAINT "usage_period_counters_organization_id_period_start_metric_pk";--> statement-breakpoint
ALTER TABLE "usage_period_counters" ADD COLUMN "generation_start" timestamp with time zone NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_period_counters" ADD CONSTRAINT "usage_period_counters_organization_id_period_start_metric_generation_start_pk" PRIMARY KEY("organization_id","period_start","metric","generation_start");--> statement-breakpoint
ALTER TABLE "usage_period_counters" ADD CONSTRAINT "usage_period_counters_generation_check" CHECK ("usage_period_counters"."generation_start" < "usage_period_counters"."period_start" + interval '1 month');
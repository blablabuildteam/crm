ALTER TABLE "target_groups" ADD COLUMN "apollo_total" integer;--> statement-breakpoint
ALTER TABLE "target_groups" ADD COLUMN "sourced_pages" integer DEFAULT 0 NOT NULL;
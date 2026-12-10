ALTER TYPE "public"."event_type" ADD VALUE 'vibe_check_started' BEFORE 'vibe_check_report';--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "vibe_check_run" jsonb;
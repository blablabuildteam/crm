ALTER TYPE "public"."event_type" ADD VALUE 'vibe_check_report';--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "vibe_check" jsonb;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "vibe_check_at" timestamp with time zone;
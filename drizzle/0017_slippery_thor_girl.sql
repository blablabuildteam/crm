ALTER TYPE "public"."event_type" ADD VALUE 'website_request';--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "website_request" jsonb;
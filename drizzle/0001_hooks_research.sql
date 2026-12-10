ALTER TABLE "companies" ADD COLUMN "current_solution" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "trigger" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "trigger_type" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "trigger_url" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "ai_research" jsonb;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "country" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "phone" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "apollo_data" jsonb;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "hook" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "hook_by" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "hook_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "notes" text;--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN "hook_snapshot" text;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "format" text DEFAULT 'custom' NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "requires_hook" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "tested_variable" text;
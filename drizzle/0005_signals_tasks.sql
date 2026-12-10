ALTER TYPE "public"."event_type" ADD VALUE 'linkedin_visit';--> statement-breakpoint
ALTER TYPE "public"."event_type" ADD VALUE 'linkedin_request';--> statement-breakpoint
ALTER TYPE "public"."event_type" ADD VALUE 'linkedin_connected';--> statement-breakpoint
ALTER TYPE "public"."event_type" ADD VALUE 'linkedin_message';--> statement-breakpoint
ALTER TYPE "public"."event_type" ADD VALUE 'linkedin_reply';--> statement-breakpoint
ALTER TYPE "public"."event_type" ADD VALUE 'scan_completed';--> statement-breakpoint
CREATE TABLE "tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contact_id" uuid,
	"company_id" uuid,
	"enrollment_id" uuid,
	"step_no" integer,
	"kind" text NOT NULL,
	"title" text,
	"body" text,
	"due_at" timestamp with time zone DEFAULT now() NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"outcome" text,
	"done_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "variant_steps" ALTER COLUMN "body" SET DEFAULT '';--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "tier" text;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "tier_manual" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "tier_reasons" jsonb;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "labels" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "mail_check" jsonb;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "scan" jsonb;--> statement-breakpoint
ALTER TABLE "companies" ADD COLUMN "scan_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "ref_code" text;--> statement-breakpoint
ALTER TABLE "contacts" ADD COLUMN "linkedin_status" text;--> statement-breakpoint
ALTER TABLE "variant_steps" ADD COLUMN "channel" text DEFAULT 'email' NOT NULL;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "angle" text;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "offer" text;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "tiers" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_company_id_companies_id_fk" FOREIGN KEY ("company_id") REFERENCES "public"."companies"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "tasks_enrollment_step_uq" ON "tasks" USING btree ("enrollment_id","step_no");--> statement-breakpoint
CREATE INDEX "tasks_open_idx" ON "tasks" USING btree ("status","due_at");--> statement-breakpoint
CREATE UNIQUE INDEX "contacts_ref_code_uq" ON "contacts" USING btree ("ref_code");
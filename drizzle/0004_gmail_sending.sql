CREATE TABLE "mailboxes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"email" text NOT NULL,
	"from_name" text,
	"refresh_token_enc" text NOT NULL,
	"signature" text,
	"daily_limit" integer DEFAULT 30 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"last_sync_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"contact_id" uuid,
	"enrollment_id" uuid,
	"mailbox_id" uuid,
	"direction" text NOT NULL,
	"step_no" integer,
	"gmail_message_id" text,
	"gmail_thread_id" text,
	"rfc_message_id" text,
	"from_email" text,
	"to_email" text,
	"subject" text,
	"body" text,
	"at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "variant_steps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"variant_id" uuid NOT NULL,
	"step_no" integer NOT NULL,
	"delay_days" integer DEFAULT 3 NOT NULL,
	"subject" text,
	"body" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN "mailbox_id" uuid;--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN "next_step_no" integer;--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN "next_send_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN "gmail_thread_id" text;--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN "last_rfc_message_id" text;--> statement-breakpoint
ALTER TABLE "enrollments" ADD COLUMN "subject" text;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "send_via" text DEFAULT 'gmail' NOT NULL;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_contact_id_contacts_id_fk" FOREIGN KEY ("contact_id") REFERENCES "public"."contacts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "messages" ADD CONSTRAINT "messages_mailbox_id_mailboxes_id_fk" FOREIGN KEY ("mailbox_id") REFERENCES "public"."mailboxes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "variant_steps" ADD CONSTRAINT "variant_steps_variant_id_variants_id_fk" FOREIGN KEY ("variant_id") REFERENCES "public"."variants"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mailboxes_email_uq" ON "mailboxes" USING btree ("email");--> statement-breakpoint
CREATE UNIQUE INDEX "messages_gmail_id_uq" ON "messages" USING btree ("gmail_message_id");--> statement-breakpoint
CREATE INDEX "messages_thread_idx" ON "messages" USING btree ("gmail_thread_id");--> statement-breakpoint
CREATE INDEX "messages_contact_idx" ON "messages" USING btree ("contact_id");--> statement-breakpoint
CREATE UNIQUE INDEX "variant_steps_uq" ON "variant_steps" USING btree ("variant_id","step_no");--> statement-breakpoint
CREATE INDEX "enrollments_next_send_idx" ON "enrollments" USING btree ("next_send_at");
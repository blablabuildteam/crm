CREATE TABLE "learnings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"detail" text,
	"evidence" text,
	"action" jsonb,
	"status" text DEFAULT 'open' NOT NULL,
	"decided_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"decided_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "reply_classifications" ADD COLUMN "reason" text;--> statement-breakpoint
CREATE INDEX "learnings_status_idx" ON "learnings" USING btree ("status","created_at");
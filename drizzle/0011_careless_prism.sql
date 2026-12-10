ALTER TABLE "campaigns" ALTER COLUMN "daily_new_contact_limit" SET DEFAULT 25;--> statement-breakpoint
ALTER TABLE "mailboxes" ALTER COLUMN "daily_limit" SET DEFAULT 60;--> statement-breakpoint
ALTER TABLE "campaigns" ADD COLUMN "linkedin_tiers" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
UPDATE "mailboxes" SET "daily_limit" = 60 WHERE "daily_limit" = 30;
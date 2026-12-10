ALTER TABLE "campaigns" ADD COLUMN "mailbox_id" uuid;--> statement-breakpoint
ALTER TABLE "mailboxes" ADD COLUMN "owner" text;
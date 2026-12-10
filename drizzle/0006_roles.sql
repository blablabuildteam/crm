ALTER TABLE "contacts" ADD COLUMN "role" text;--> statement-breakpoint
ALTER TABLE "variants" ADD COLUMN "roles" text[] DEFAULT '{}' NOT NULL;
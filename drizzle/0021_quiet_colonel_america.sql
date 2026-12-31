ALTER TABLE "target_groups" ALTER COLUMN "sourced_pages" DROP NOT NULL;--> statement-breakpoint
-- Groepen van vóór het bijhouden van pagina's (0 met leden): positie onbekend, dus schatten.
UPDATE "target_groups" g SET "sourced_pages" = NULL WHERE "sourced_pages" = 0 AND "import_list" IS NULL AND EXISTS (SELECT 1 FROM "target_group_members" m WHERE m."target_group_id" = g."id");

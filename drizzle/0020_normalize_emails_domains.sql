-- E-mailadressen en domeinen op één manier opslaan, zodat suppressie en reply-herkenning altijd matchen.
UPDATE "contacts" SET "email" = lower(trim("email")) WHERE "email" IS NOT NULL AND "email" <> lower(trim("email"));--> statement-breakpoint
UPDATE "suppressions" SET "email" = lower(trim("email")) WHERE "email" IS NOT NULL AND "email" <> lower(trim("email"));--> statement-breakpoint
UPDATE "suppressions" SET "domain" = regexp_replace(regexp_replace(regexp_replace(lower(trim("domain")), '^https?://', ''), '^www\.', ''), '[/?#].*$', '') WHERE "domain" IS NOT NULL;--> statement-breakpoint
UPDATE "companies" SET "domain" = regexp_replace(regexp_replace(regexp_replace(lower(trim("domain")), '^https?://', ''), '^www\.', ''), '[/?#].*$', '') WHERE "domain" IS NOT NULL AND "domain" ~ '(^https?://|^www\.|[A-Z/?#]|^\s|\s$)';

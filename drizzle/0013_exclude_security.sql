-- Security-/pentestbedrijven (concurrenten, bv. Hadrian) die al in het CRM staan: blokkeren en stoppen.
-- Zelfde patroon als SECURITY_PATTERN in src/lib/exclusions.ts.
INSERT INTO suppressions (domain, reason)
  SELECT DISTINCT lower(co.domain), 'uitgesloten: security-bedrijf' FROM companies co
  WHERE co.id IN (SELECT id FROM companies WHERE concat_ws(' | ', name, industry, enrichment->>'description', enrichment->>'keywords') ~* 'penetration test|pen ?test|ethical hack|cyber ?security|cyber security|information security|infosec|network security|computer & network security|application security|appsec|offensive security|red team|bug bounty|vulnerability (scan|management|assessment)|attack surface|managed security|security operations|threat (intel|detection|hunting)|incident response|security awareness|security audit|security testing|devsecops|zero trust') AND co.domain IS NOT NULL
    AND NOT EXISTS (SELECT 1 FROM suppressions x WHERE x.domain = lower(co.domain));
--> statement-breakpoint
UPDATE enrollments SET status = 'stopped', next_send_at = NULL
  WHERE status IN ('active', 'waiting_task') AND contact_id IN (SELECT c.id FROM contacts c WHERE c.company_id IN (SELECT id FROM companies WHERE concat_ws(' | ', name, industry, enrichment->>'description', enrichment->>'keywords') ~* 'penetration test|pen ?test|ethical hack|cyber ?security|cyber security|information security|infosec|network security|computer & network security|application security|appsec|offensive security|red team|bug bounty|vulnerability (scan|management|assessment)|attack surface|managed security|security operations|threat (intel|detection|hunting)|incident response|security awareness|security audit|security testing|devsecops|zero trust'));
--> statement-breakpoint
UPDATE tasks SET status = 'cancelled'
  WHERE status = 'open' AND contact_id IN (SELECT c.id FROM contacts c WHERE c.company_id IN (SELECT id FROM companies WHERE concat_ws(' | ', name, industry, enrichment->>'description', enrichment->>'keywords') ~* 'penetration test|pen ?test|ethical hack|cyber ?security|cyber security|information security|infosec|network security|computer & network security|application security|appsec|offensive security|red team|bug bounty|vulnerability (scan|management|assessment)|attack surface|managed security|security operations|threat (intel|detection|hunting)|incident response|security awareness|security audit|security testing|devsecops|zero trust'));
--> statement-breakpoint
UPDATE companies SET stage = 'do_not_contact',
  labels = array(SELECT DISTINCT unnest(labels || array['uitgesloten:security']::text[]) ORDER BY 1)
  WHERE id IN (SELECT id FROM companies WHERE concat_ws(' | ', name, industry, enrichment->>'description', enrichment->>'keywords') ~* 'penetration test|pen ?test|ethical hack|cyber ?security|cyber security|information security|infosec|network security|computer & network security|application security|appsec|offensive security|red team|bug bounty|vulnerability (scan|management|assessment)|attack surface|managed security|security operations|threat (intel|detection|hunting)|incident response|security awareness|security audit|security testing|devsecops|zero trust');

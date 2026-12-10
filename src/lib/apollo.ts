/**
 * Dunne Apollo.io REST-client. Alle velden die we teruglezen worden defensief gemapt:
 * Apollo wijzigt response-vormen af en toe, controleer bij twijfel https://docs.apollo.io.
 * Let op: people-enrichment (e-mails onthullen) kost Apollo-credits.
 */
const BASE = "https://api.apollo.io/api/v1";

export class ApolloError extends Error {
  constructor(public status: number, public body: string) {
    super(`Apollo ${status}: ${body.slice(0, 300)}`);
  }
}

async function apollo<T>(path: string, init: { method?: "GET" | "POST"; body?: unknown; query?: Record<string, string | string[] | number | undefined> } = {}): Promise<T> {
  const key = process.env.APOLLO_API_KEY ?? process.env.APOLLO_KEY;
  if (!key) throw new Error("APOLLO_API_KEY ontbreekt");
  const url = new URL(BASE + path);
  for (const [k, v] of Object.entries(init.query ?? {})) {
    if (v === undefined) continue;
    if (Array.isArray(v)) v.forEach((x) => url.searchParams.append(`${k}[]`, x));
    else url.searchParams.set(k, String(v));
  }
  for (let attempt = 0; attempt < 4; attempt++) {
    const res = await fetch(url, {
      method: init.method ?? "POST",
      headers: { "Content-Type": "application/json", "Cache-Control": "no-cache", "X-Api-Key": key },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: "no-store",
    });
    if (res.status === 429) {
      const wait = Number(res.headers.get("retry-after") ?? 2 ** attempt);
      await new Promise((r) => setTimeout(r, Math.min(wait, 30) * 1000));
      continue;
    }
    const text = await res.text();
    if (!res.ok) throw new ApolloError(res.status, text);
    return JSON.parse(text) as T;
  }
  throw new ApolloError(429, "rate limited na 4 pogingen");
}

export type ApolloOrg = {
  id: string; name: string; primary_domain?: string; website_url?: string; industry?: string;
  estimated_num_employees?: number; country?: string; city?: string; linkedin_url?: string;
  short_description?: string; keywords?: string[]; technology_names?: string[];
  founded_year?: number; annual_revenue_printed?: string; total_funding_printed?: string;
  latest_funding_stage?: string; latest_funding_round_date?: string; publicly_traded_symbol?: string;
  current_technologies?: { name: string; category?: string }[];
};
export type ApolloPerson = {
  id: string; first_name?: string; last_name?: string; name?: string; title?: string; seniority?: string;
  email?: string | null; email_status?: string | null; linkedin_url?: string;
  organization_id?: string; organization?: ApolloOrg;
  city?: string; state?: string; country?: string; headline?: string; departments?: string[];
  subdepartments?: string[]; twitter_url?: string; photo_url?: string;
  employment_history?: { organization_name?: string; title?: string; start_date?: string; end_date?: string | null; current?: boolean }[];
  phone_numbers?: { sanitized_number?: string }[];
};

/** Filters zoals Apollo ze accepteert, bv. { organization_locations: ["Netherlands"], organization_num_employees_ranges: ["11,50"] } */
export type CompanyFilters = Record<string, unknown>;
export type PeopleFilters = { person_titles?: string[]; person_seniorities?: string[]; [k: string]: unknown };

export async function searchCompanies(filters: CompanyFilters, page = 1, perPage = 25) {
  const r = await apollo<{ organizations?: ApolloOrg[]; accounts?: ApolloOrg[]; pagination?: { total_entries?: number; total_pages?: number } }>(
    "/mixed_companies/search", { body: { ...filters, page, per_page: perPage } });
  return { organizations: [...(r.organizations ?? []), ...(r.accounts ?? [])], pagination: r.pagination };
}

/** Zoekt mensen bij gegeven organisaties. Levert géén e-mailadressen; daarvoor enrichPeople. */
export async function searchPeople(orgIds: string[], filters: PeopleFilters, page = 1, perPage = 25) {
  const r = await apollo<{ people?: ApolloPerson[] }>("/mixed_people/api_search", {
    body: { ...filters, organization_ids: orgIds, page, per_page: perPage },
  });
  return r.people ?? [];
}

/** Onthult zakelijke e-mail (kost credits). Max 10 per call. */
export async function enrichPeople(personIds: string[]) {
  const out: ApolloPerson[] = [];
  for (let i = 0; i < personIds.length; i += 10) {
    const r = await apollo<{ matches?: (ApolloPerson | null)[] }>("/people/bulk_match", {
      body: { details: personIds.slice(i, i + 10).map((id) => ({ id })), reveal_personal_emails: false },
    });
    out.push(...((r.matches ?? []).filter(Boolean) as ApolloPerson[]));
  }
  return out;
}

export async function createContact(input: {
  first_name?: string | null; last_name?: string | null; email: string; title?: string | null;
  organization_name?: string | null; website_url?: string | null;
  /** Custom fields op id, zie listCustomFields(). Gebruik o.a. voor de AI-opener. */
  typed_custom_fields?: Record<string, string>;
}) {
  const r = await apollo<{ contact: { id: string } }>("/contacts", { body: { ...input, run_dedupe: true } });
  return r.contact;
}

export async function updateContact(contactId: string, input: Record<string, unknown>) {
  return apollo<{ contact: { id: string } }>(`/contacts/${contactId}`, { method: "POST", body: input });
}

export async function addToSequence(sequenceId: string, contactIds: string[], emailAccountId: string) {
  return apollo<unknown>(`/emailer_campaigns/${sequenceId}/add_contact_ids`, {
    body: {
      emailer_campaign_id: sequenceId,
      contact_ids: contactIds,
      send_email_from_email_account_id: emailAccountId,
      sequence_active_in_other_campaigns: false,
      sequence_no_email: false,
    },
  });
}

export async function removeFromSequences(contactIds: string[], sequenceIds: string[]) {
  return apollo<unknown>("/emailer_campaigns/remove_or_stop_contact_ids", {
    body: { emailer_campaign_ids: sequenceIds, contact_ids: contactIds, mode: "remove" },
  });
}

export async function listSequences() {
  const r = await apollo<{ emailer_campaigns?: { id: string; name: string; active?: boolean }[] }>("/emailer_campaigns/search", { body: { per_page: 100 } });
  return r.emailer_campaigns ?? [];
}

export async function listEmailAccounts() {
  const r = await apollo<{ email_accounts?: { id: string; email: string; active?: boolean }[] }>("/email_accounts", { method: "GET" });
  return r.email_accounts ?? [];
}

export async function listCustomFields() {
  const r = await apollo<{ typed_custom_fields?: { id: string; name: string; modality?: string }[] }>("/typed_custom_fields", { method: "GET" });
  return r.typed_custom_fields ?? [];
}

/** Losse verstuurde mail uit een sequence, met tracking-tellers. */
export type ApolloEmailerMessage = {
  id: string; contact_id?: string; emailer_campaign_id?: string; status?: string; subject?: string;
  completed_at?: string | null; created_at?: string;
  num_opens?: number; num_clicks?: number; replied?: boolean; bounce?: boolean;
  opened_at?: string | null; clicked_at?: string | null; replied_at?: string | null;
  not_sent_reason?: string | null;
};

export async function searchEmailerMessages(sequenceIds: string[], page = 1) {
  const r = await apollo<{ emailer_messages?: ApolloEmailerMessage[]; pagination?: { total_pages?: number } }>(
    "/emailer_messages/search", { method: "GET", query: { emailer_campaign_ids: sequenceIds, page, per_page: 100 } });
  const messages = r.emailer_messages ?? [];
  // Apollo laat pagination soms weg: zolang een volle pagina terugkomt, is er mogelijk meer.
  return { messages, totalPages: r.pagination?.total_pages ?? (messages.length === 100 ? page + 1 : page) };
}

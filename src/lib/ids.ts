/** Een id uit de URL: alleen een geldige UUID gaat naar de database (anders gooit Postgres een fout en zie je een 500). */
export const isUuid = (s: unknown): s is string => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

export const TEST_DB = "crm_test";
const base = () => process.env.TEST_DATABASE_URL ?? "postgres://postgres@localhost:5499/postgres";
/** Verbinding met de beheerdatabase (om crm_test aan te maken). */
export const adminDatabaseUrl = () => base();
export const testDatabaseUrl = () => { const u = new URL(base()); u.pathname = `/${TEST_DB}`; return u.toString(); };

/** Verzendvenster, werkdagen en feestdagen in Europe/Amsterdam. */
const TZ = "Europe/Amsterdam";

function parts(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { weekday: p.weekday as string, minutes: Number(p.hour) * 60 + Number(p.minute), ymd: `${p.year}-${p.month}-${p.day}`, year: Number(p.year) };
}

export const WINDOW = { start: 8 * 60 + 30, end: 17 * 60 + 30 };

/** Paaszondag (Meeus/Jones/Butcher), als YYYY-MM-DD. */
function easter(y: number) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31), day = ((h + l - 7 * m + 114) % 31) + 1;
  return Date.UTC(y, month - 1, day);
}
const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Nederlandse feestdagen: dan mailen we niet (niemand leest het, en het oogt geautomatiseerd). */
export function holidays(y: number): Map<string, string> {
  const e = easter(y), day = 864e5;
  const kings = new Date(Date.UTC(y, 3, 27)).getUTCDay() === 0 ? `${y}-04-26` : `${y}-04-27`;
  return new Map([
    [`${y}-01-01`, "Nieuwjaarsdag"], [ymd(e - 2 * day), "Goede Vrijdag"], [ymd(e + day), "Tweede Paasdag"], [kings, "Koningsdag"],
    [`${y}-05-05`, "Bevrijdingsdag"], [ymd(e + 39 * day), "Hemelvaartsdag"], [ymd(e + 50 * day), "Tweede Pinksterdag"],
    [`${y}-12-24`, "Kerstavond"], [`${y}-12-25`, "Eerste Kerstdag"], [`${y}-12-26`, "Tweede Kerstdag"], [`${y}-12-31`, "Oudejaarsdag"],
  ]);
}

/** "2027-01-05T14:00" uit een formulier is Nederlandse tijd; de server draait in UTC. */
export function amsterdamToIso(local: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(local)) return null;
  const utc = new Date(`${local.slice(0, 16)}Z`);
  if (Number.isNaN(utc.getTime())) return null;
  const shown = new Date(`${utc.toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).replace(" ", "T")}Z`);
  return new Date(utc.getTime() - (shown.getTime() - utc.getTime())).toISOString();
}


export function holidayName(d = new Date()) {
  const p = parts(d);
  return holidays(p.year).get(p.ymd) ?? null;
}

const isBusinessDay = (d: Date) => !["Sat", "Sun"].includes(parts(d).weekday) && !holidayName(d);

export function inSendWindow(d = new Date()) {
  const { minutes } = parts(d);
  return isBusinessDay(d) && minutes >= WINDOW.start && minutes < WINDOW.end;
}

/** Tel N werkdagen op (weekend en feestdagen tellen niet) en kies een willekeurig moment binnen het venster (menselijk ritme). */
export function addBusinessDays(from: Date, days: number) {
  let d = new Date(from);
  let added = 0;
  while (added < days || !isBusinessDay(d)) {
    d = new Date(d.getTime() + 24 * 3600 * 1000);
    if (isBusinessDay(d)) added++;
  }
  const { minutes } = parts(d);
  const target = WINDOW.start + Math.floor(Math.random() * (WINDOW.end - WINDOW.start - 30));
  return new Date(d.getTime() + (target - minutes) * 60 * 1000);
}

/** Vul {{first_name}}, {{company}}, {{vibe_hook}}, {{city}}. Onbekende variabelen blijven staan (en blokkeren verzending). */
export function render(tpl: string, vars: Record<string, string | null | undefined>) {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => vars[k] ?? m).replace(/\n{3,}/g, "\n\n").trim();
}
export const hasUnfilled = (s: string) => /\{\{\s*\w+\s*\}\}/.test(s);

/** Einde van de dag in Nederland (de server draait in UTC). */
export function endOfAmsterdamDay(d = new Date()) {
  const ymdNl = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Amsterdam" }).format(d);
  return new Date(new Date(amsterdamToIso(`${ymdNl}T23:59`)!).getTime() + 59_999);
}

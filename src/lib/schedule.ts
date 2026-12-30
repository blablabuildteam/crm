/** Verzendvenster en werkdagen in Europe/Amsterdam. */
const TZ = "Europe/Amsterdam";

function parts(d: Date) {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
    .formatToParts(d).map((x) => [x.type, x.value]));
  return { weekday: p.weekday as string, minutes: Number(p.hour) * 60 + Number(p.minute) };
}

export const WINDOW = { start: 8 * 60 + 30, end: 17 * 60 + 30 };

export function inSendWindow(d = new Date()) {
  const { weekday, minutes } = parts(d);
  return !["Sat", "Sun"].includes(weekday) && minutes >= WINDOW.start && minutes < WINDOW.end;
}

/** "2027-01-05T14:00" uit een formulier is Nederlandse tijd; de server draait in UTC. */
export function amsterdamToIso(local: string) {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(local)) return null;
  const utc = new Date(`${local.slice(0, 16)}Z`);
  if (Number.isNaN(utc.getTime())) return null;
  const shown = new Date(`${utc.toLocaleString("sv-SE", { timeZone: "Europe/Amsterdam" }).replace(" ", "T")}Z`);
  return new Date(utc.getTime() - (shown.getTime() - utc.getTime())).toISOString();
}

/** Tel N werkdagen op en kies een willekeurig moment binnen het venster (menselijk ritme). */
export function addBusinessDays(from: Date, days: number) {
  let d = new Date(from);
  let added = 0;
  while (added < days) {
    d = new Date(d.getTime() + 24 * 3600 * 1000);
    if (!["Sat", "Sun"].includes(parts(d).weekday)) added++;
  }
  // zet op een willekeurig tijdstip binnen het venster op die dag
  const { minutes } = parts(d);
  const target = WINDOW.start + Math.floor(Math.random() * (WINDOW.end - WINDOW.start - 30));
  return new Date(d.getTime() + (target - minutes) * 60 * 1000);
}

/** Vul {{first_name}}, {{company}}, {{vibe_hook}}, {{city}}. Onbekende variabelen blijven staan (en blokkeren verzending). */
export function render(tpl: string, vars: Record<string, string | null | undefined>) {
  return tpl.replace(/\{\{\s*(\w+)\s*\}\}/g, (m, k: string) => vars[k] ?? m).replace(/\n{3,}/g, "\n\n").trim();
}
export const hasUnfilled = (s: string) => /\{\{\s*\w+\s*\}\}/.test(s);

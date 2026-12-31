import { syncInbox, sendDue } from "@/lib/services/mail";
import { materializeTasks } from "@/lib/services/tasks";
import { cronAuthorized } from "@/lib/auth";
import { withLock } from "@/lib/lock";

export const maxDuration = 300;

/** Elke 15 min (vercel.json): eerst inbox lezen (replies stoppen reeksen), dan versturen wat aan de beurt is. */
export async function GET(req: Request) {
  if (!cronAuthorized(req)) return new Response("unauthorized", { status: 401 });
  // Eén run tegelijk: twee overlappende runs (dubbele cron, of handmatig) kunnen zo nooit allebei versturen.
  const r = await withLock("cron:mail", 290, async () => {
    const inbox = await syncInbox().catch((e) => ({ error: String(e) }));
    const tasks = await materializeTasks().catch((e) => ({ error: String(e) }));
    const send = await sendDue().catch((e) => ({ error: String(e) }));
    return { inbox, tasks, send };
  });
  return Response.json(r.ran ? r.result : { skipped: "vorige run loopt nog" });
}

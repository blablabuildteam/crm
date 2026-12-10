import { syncInbox, sendDue } from "@/lib/services/mail";
import { materializeTasks } from "@/lib/services/tasks";
import { safeEqual } from "@/lib/secrets";

export const maxDuration = 300;

/** Elke 15 min (vercel.json): eerst inbox lezen (replies stoppen reeksen), dan versturen wat aan de beurt is. */
export async function GET(req: Request) {
  if (!safeEqual(req.headers.get("authorization"), `Bearer ${process.env.CRON_SECRET}`)) return new Response("unauthorized", { status: 401 });
  const inbox = await syncInbox().catch((e) => ({ error: String(e) }));
  const tasks = await materializeTasks().catch((e) => ({ error: String(e) }));
  const send = await sendDue().catch((e) => ({ error: String(e) }));
  return Response.json({ inbox, tasks, send });
}

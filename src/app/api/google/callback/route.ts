import { cookies } from "next/headers";
import { connectMailbox } from "@/lib/services/mail";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const expected = jar.get("g_state")?.value;
  jar.delete("g_state");
  const back = (q: string) => Response.redirect(new URL(`/settings?${q}`, process.env.APP_URL ?? url.origin), 302);
  if (url.searchParams.get("error")) return back(`gmail_error=${encodeURIComponent(url.searchParams.get("error")!)}`);
  if (!expected || url.searchParams.get("state") !== expected) return back("gmail_error=state");
  try {
    const email = await connectMailbox(url.searchParams.get("code") ?? "", url.origin);
    return back(`gmail=${encodeURIComponent(email)}`);
  } catch (e) {
    return back(`gmail_error=${encodeURIComponent(e instanceof Error ? e.message.slice(0, 200) : "onbekend")}`);
  }
}

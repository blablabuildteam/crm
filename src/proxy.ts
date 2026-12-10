import { NextResponse, type NextRequest } from "next/server";
import { readSession, SESSION_COOKIE } from "@/lib/session";

/** Het oude Vercel-adres stuurt door naar APP_URL (bv. crm.blablabuild.com), zodat iedereen op één adres werkt. */
const OLD_HOST = "crm-blablabuild.vercel.app";

/** Alles achter login, behalve de loginpagina, cron en webhooks (die hebben eigen secrets en werken op elk adres). */
export async function proxy(req: NextRequest) {
  const app = process.env.APP_URL ? new URL(process.env.APP_URL) : null;
  if (app && req.nextUrl.host === OLD_HOST && app.host !== OLD_HOST) {
    return NextResponse.redirect(new URL(req.nextUrl.pathname + req.nextUrl.search, app.origin), 308);
  }
  if (req.nextUrl.pathname === "/login" || req.nextUrl.pathname.startsWith("/login/")) return NextResponse.next();
  const session = await readSession(req.cookies.get(SESSION_COOKIE)?.value);
  if (session) return NextResponse.next();
  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = req.nextUrl.pathname === "/" ? "" : `?next=${encodeURIComponent(req.nextUrl.pathname + req.nextUrl.search)}`;
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!api/cron|api/webhooks|_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)"],
};

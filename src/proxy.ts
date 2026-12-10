import { NextResponse, type NextRequest } from "next/server";

/**
 * Eenvoudige basic auth voor het hele CRM (MVP). Cron en webhooks hebben eigen secrets.
 * Volgende stap: Google-login beperkt tot het bedrijfsdomein.
 */
export function proxy(req: NextRequest) {
  const user = process.env.CRM_USER, pass = process.env.CRM_PASSWORD;
  if (!user || !pass) {
    return process.env.NODE_ENV === "production"
      ? new NextResponse("CRM_USER/CRM_PASSWORD niet ingesteld", { status: 503 })
      : NextResponse.next();
  }
  const header = req.headers.get("authorization") ?? "";
  if (header.startsWith("Basic ")) {
    const [u, ...rest] = atob(header.slice(6)).split(":");
    if (u === user && rest.join(":") === pass) return NextResponse.next();
  }
  return new NextResponse("Auth vereist", { status: 401, headers: { "WWW-Authenticate": 'Basic realm="CRM"' } });
}

export const config = {
  matcher: ["/((?!api/cron|api/webhooks|_next/static|_next/image|favicon.ico).*)"],
};

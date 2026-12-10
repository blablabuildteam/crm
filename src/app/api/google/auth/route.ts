import { randomBytes } from "crypto";
import { cookies } from "next/headers";
import { authUrl } from "@/lib/gmail";

/** Start "Gmail koppelen" (alleen voor ingelogde CRM-gebruikers; de proxy bewaakt dit pad). */
export async function GET(req: Request) {
  const state = randomBytes(16).toString("hex");
  (await cookies()).set("g_state", state, { httpOnly: true, sameSite: "lax", path: "/", maxAge: 600, secure: new URL(req.url).protocol === "https:" });
  return Response.redirect(authUrl(new URL(req.url).origin, state), 302);
}

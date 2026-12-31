"use server";

import { and, eq, gt, lt, or, sql } from "drizzle-orm";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { authConfigured, checkCredentials, createSession, safeNext, SESSION_COOKIE } from "@/lib/session";

export type LoginState = { error?: string; user?: string };

/** Rem op raden: max 8 mislukte pogingen per IP of per gebruikersnaam per 15 minuten. */
const MAX_FAILS = 8;
const WINDOW = sql`now() - interval '15 minutes'`;

export async function login(_prev: LoginState, f: FormData): Promise<LoginState> {
  const user = String(f.get("user") ?? "").trim().slice(0, 100);
  const pass = String(f.get("password") ?? "").slice(0, 500);
  const h = await headers();
  const ip = (h.get("x-forwarded-for") ?? "").split(",")[0].trim().slice(0, 64) || "onbekend";
  const name = user.toLowerCase();
  if (!authConfigured()) return { error: "Inloggen staat uit: AUTH_SECRET ontbreekt in Vercel.", user };

  const d = db();
  const { loginAttempts: la } = schema;
  const [{ fails }] = await d.select({ fails: sql<number>`count(*)::int` }).from(la)
    .where(and(eq(la.ok, false), gt(la.at, WINDOW), or(eq(la.ip, ip), eq(la.username, name))));
  if (fails >= MAX_FAILS) return { error: "Te veel pogingen. Wacht een kwartier en probeer het dan opnieuw.", user };

  const ok = checkCredentials(user, pass);
  await d.insert(la).values({ ip, username: name, ok });
  if (Math.random() < 0.05) await d.delete(la).where(lt(la.at, sql`now() - interval '2 days'`));
  if (!ok) {
    await new Promise((r) => setTimeout(r, 400));
    return { error: "Dat klopt niet helemaal. Nog een keer?", user };
  }
  const s = await createSession(user);
  (await cookies()).set(SESSION_COOKIE, s.value, { httpOnly: true, secure: h.get("x-forwarded-proto") === "https", sameSite: "lax", path: "/", maxAge: s.maxAge });
  redirect(safeNext(String(f.get("next") ?? "/")));
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

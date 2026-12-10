"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { checkCredentials, createSession, SESSION_COOKIE } from "@/lib/session";

export type LoginState = { error?: string; user?: string };

export async function login(_prev: LoginState, f: FormData): Promise<LoginState> {
  const user = String(f.get("user") ?? "").trim();
  const pass = String(f.get("password") ?? "");
  const next = String(f.get("next") ?? "/");
  if (!checkCredentials(user, pass)) {
    await new Promise((r) => setTimeout(r, 600)); // remt brute force
    return { error: "Dat klopt niet helemaal. Nog een keer?", user };
  }
  const s = await createSession(user);
  (await cookies()).set(SESSION_COOKIE, s.value, { httpOnly: true, secure: (await headers()).get("x-forwarded-proto") === "https", sameSite: "lax", path: "/", maxAge: s.maxAge });
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function logout() {
  (await cookies()).delete(SESSION_COOKIE);
  redirect("/login");
}

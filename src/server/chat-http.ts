import "server-only";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { getActor } from "./auth/session";
import { readBodyCapped } from "./body";
import { AppError } from "./errors";
import { GUEST_HOURS } from "@/domain/live-chat";
import type { Visitor } from "./services/live-chat";

/** What the chat routes share: who is asking, same-origin writes, JSON errors. */
const GUEST_COOKIE = "vt_chat";

export async function visitor(): Promise<Visitor> {
  const token = (await cookies()).get(GUEST_COOKIE)?.value;
  return { actor: await getActor(), token: token && /^[\w-]{20,100}$/.test(token) ? token : null };
}

/** Script can't read it, other sites can't send it with a write, and it ends with the guest session. */
export async function keepGuest(token: string) {
  (await cookies()).set(GUEST_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/chat", maxAge: GUEST_HOURS * 3600 });
}

export function sameOrigin(req: Request) {
  let host = "";
  try { host = new URL(req.headers.get("origin") ?? "").host; } catch { /* missing or malformed */ }
  if (!host || host !== req.headers.get("host")) throw new AppError("FORBIDDEN", "Forbidden", 403);
}

export async function jsonBody(req: Request): Promise<unknown> {
  const raw = await readBodyCapped(req, 32_000);
  if (raw === null) throw new AppError("TOO_LARGE", "Your message is too long.", 413);
  try {
    return JSON.parse(raw);
  } catch {
    throw new AppError("INVALID", "Invalid request.", 400);
  }
}

export async function reply(run: () => Promise<unknown>) {
  const headers = { "cache-control": "no-store" };
  try {
    return NextResponse.json((await run()) ?? { ok: true }, { headers });
  } catch (e) {
    if (e instanceof AppError) return NextResponse.json({ error: e.message, code: e.code }, { status: e.status, headers });
    if (e instanceof ZodError) return NextResponse.json({ error: "Invalid request.", code: "INVALID" }, { status: 400, headers });
    console.error("[chat] request failed", e);
    return NextResponse.json({ error: "Something went wrong. Please try again.", code: "INTERNAL" }, { status: 500, headers });
  }
}

/** ?since= from the browser: a time, or everything. */
export function sinceOf(url: URL) {
  const d = new Date(url.searchParams.get("since") ?? "");
  return Number.isNaN(d.getTime()) ? null : d;
}

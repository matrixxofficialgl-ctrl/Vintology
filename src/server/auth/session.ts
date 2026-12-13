import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { db, onCloudflare } from "@/server/db";
import { newToken, sha256 } from "./crypto";
import { clientIpFrom } from "./client-ip";
import { loadActor, type Actor } from "./actor";

export const SESSION_COOKIE = "vt_session";
const DAY = 24 * 60 * 60 * 1000;
const SHORT_TTL = 1 * DAY;
const REMEMBER_TTL = 30 * DAY;
const TOUCH_INTERVAL = 15 * 60 * 1000;

async function requestMeta() {
  const h = await headers();
  return {
    userAgent: h.get("user-agent")?.slice(0, 300) ?? null,
    ip: clientIpFrom(h, onCloudflare),
  };
}

export async function clientIp() {
  return (await requestMeta()).ip ?? "unknown";
}

export async function createSession(userId: string, remember: boolean) {
  const token = newToken();
  const ttl = remember ? REMEMBER_TTL : SHORT_TTL;
  const meta = await requestMeta();
  await db.session.create({
    data: { userId, tokenHash: sha256(token), remember, expiresAt: new Date(Date.now() + ttl), ...meta },
  });
  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    // session cookie (no maxAge) unless "remember me"
    ...(remember ? { maxAge: ttl / 1000 } : {}),
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) await db.session.updateMany({ where: { tokenHash: sha256(token), revokedAt: null }, data: { revokedAt: new Date() } });
  jar.delete(SESSION_COOKIE);
}

/** Returns the current session row id + user id if the cookie is valid. */
export const getSession = cache(async () => {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token || token.length > 100) return null;
  const session = await db.session.findUnique({ where: { tokenHash: sha256(token) } });
  if (!session || session.revokedAt || session.expiresAt < new Date()) return null;
  if (Date.now() - session.lastSeenAt.getTime() > TOUCH_INTERVAL) {
    // sliding expiry for "remember me" sessions; best-effort
    const data: { lastSeenAt: Date; expiresAt?: Date } = { lastSeenAt: new Date() };
    if (session.remember) data.expiresAt = new Date(Date.now() + REMEMBER_TTL);
    await db.session.update({ where: { id: session.id }, data }).catch(() => {});
  }
  return { id: session.id, userId: session.userId };
});

/** Current actor or null. Memoised per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const s = await getSession();
  return s ? loadActor(s.userId) : null;
});

/** For pages: redirect to login when signed out. */
export async function requirePageActor(nextPath?: string): Promise<Actor> {
  const actor = await getActor();
  if (!actor) redirect(`/login${nextPath ? `?next=${encodeURIComponent(nextPath)}` : ""}`);
  return actor;
}

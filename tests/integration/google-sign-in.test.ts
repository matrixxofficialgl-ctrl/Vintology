import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { loadActor } from "@/server/auth/actor";
import { authenticate, signInWithGoogle, signup } from "@/server/services/auth";
import { makeUser, resetDb } from "../support/factories";

beforeEach(async () => {
  await resetDb();
});

describe("Google sign-in (Firebase)", () => {
  it("creates a verified shopper account with no password on first sign-in", async () => {
    const id = await signInWithGoogle({ googleId: "g-1", email: "new.buyer@gmail.com", name: "New Buyer" });
    const user = await db.user.findUniqueOrThrow({ where: { id }, include: { oauthAccounts: true, profile: true } });
    expect(user.email).toBe("new.buyer@gmail.com");
    expect(user.passwordHash).toBeNull();
    expect(user.emailVerifiedAt).not.toBeNull();
    expect(user.profile?.displayName).toBe("New Buyer");
    expect(user.oauthAccounts.map((a) => [a.provider, a.providerAccountId])).toEqual([["google", "g-1"]]);
    expect((await loadActor(id))!.roles).toEqual(["shopper"]);
    expect(await db.auditLog.count({ where: { action: "auth.google_signup", entityId: id } })).toBe(1);
    // the same Google account signs into the same user next time
    await expect(signInWithGoogle({ googleId: "g-1", email: "new.buyer@gmail.com", name: "New Buyer" })).resolves.toBe(id);
    expect(await db.user.count()).toBe(1);
  });

  it("links an unverified email/password account but removes its password (pre-hijacking defence)", async () => {
    const u = await signup({ name: "Sara", email: "sara@gmail.com", password: "correct-horse-9", intent: "seller" });
    // a session the (possibly impostor) password holder might be using
    const session = await db.session.create({
      data: { userId: u.id, tokenHash: "pre-hijack-session", expiresAt: new Date(Date.now() + 86_400_000) },
    });
    await expect(signInWithGoogle({ googleId: "g-sara", email: "sara@gmail.com", name: "Sara K" })).resolves.toBe(u.id);
    const stored = await db.user.findUniqueOrThrow({ where: { id: u.id }, include: { oauthAccounts: true } });
    expect(stored.oauthAccounts).toHaveLength(1);
    expect(stored.emailVerifiedAt).not.toBeNull(); // Google verified the address
    expect(stored.name).toBe("Sara"); // existing profile untouched
    // The unverified password is gone and its sessions are revoked: only the
    // verified Google identity (or a fresh reset) can sign in now.
    expect(stored.passwordHash).toBeNull();
    await expect(authenticate("sara@gmail.com", "correct-horse-9")).rejects.toMatchObject({ code: "INVALID_CREDENTIALS" });
    expect((await db.session.findUniqueOrThrow({ where: { id: session.id } })).revokedAt).not.toBeNull();
    expect(await db.auditLog.count({ where: { action: "auth.google_link_password_removed", entityId: u.id } })).toBe(1);
    expect(await db.notification.count({ where: { userId: u.id, category: "SECURITY" } })).toBeGreaterThan(0);
    expect((await loadActor(u.id))!.roles.sort()).toEqual(["individual_seller", "shopper"]);
    // second Google sign-in is a plain linked sign-in
    await expect(signInWithGoogle({ googleId: "g-sara", email: "sara@gmail.com", name: "Sara K" })).resolves.toBe(u.id);
  });

  it("keeps the password when linking an already-verified account", async () => {
    const u = await signup({ name: "Bilal", email: "bilal@gmail.com", password: "correct-horse-9", intent: "shopper" });
    await db.user.update({ where: { id: u.id }, data: { emailVerifiedAt: new Date() } });
    await expect(signInWithGoogle({ googleId: "g-bilal", email: "bilal@gmail.com", name: "Bilal" })).resolves.toBe(u.id);
    await expect(authenticate("bilal@gmail.com", "correct-horse-9")).resolves.toBe(u.id);
    expect(await db.auditLog.count({ where: { action: "auth.google_link_password_removed", entityId: u.id } })).toBe(0);
  });

  it("keeps staff accounts on password sign-in", async () => {
    const admin = await makeUser(["super_admin"]);
    await expect(signInWithGoogle({ googleId: "g-admin", email: admin.email, name: "Admin" })).rejects.toMatchObject({ code: "PASSWORD_REQUIRED" });
    expect(await db.oAuthAccount.count()).toBe(0);
  });

  it("keeps two-step accounts on password sign-in", async () => {
    const u = await makeUser(["shopper"]);
    await db.user.update({ where: { id: u.userId }, data: { twoFactorEnabled: true } });
    await expect(signInWithGoogle({ googleId: "g-2fa", email: u.email, name: "X" })).rejects.toMatchObject({ code: "PASSWORD_REQUIRED" });
  });

  it("refuses suspended accounts", async () => {
    const u = await makeUser(["shopper"]);
    await db.user.update({ where: { id: u.userId }, data: { status: "SUSPENDED" } });
    await expect(signInWithGoogle({ googleId: "g-s", email: u.email, name: "X" })).rejects.toMatchObject({ code: "SUSPENDED" });
  });
});

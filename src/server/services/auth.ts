import { appUrl } from "@/lib/app-url";
import "server-only";
import { db, type Tx } from "@/server/db";
import { AppError, conflict, invalid } from "@/server/errors";
import { hashPassword, newToken, sha256, verifyPassword } from "@/server/auth/crypto";
import type { Actor } from "@/server/auth/actor";
import type { GoogleIdentity } from "@/server/auth/firebase";
import { notifyUsers } from "./notifications";
import { audit } from "./audit";
import { kickOutbox } from "./outbox";
import { slugify, slugSuffix } from "@/lib/slug";
import type { SignupIntent } from "@/schemas/auth";
import type { RoleKey } from "@/domain/permissions";

const MAX_FAILED = 5;
const LOCK_MINUTES = 15;
const APP_URL = appUrl;

const INTENT_ROLE: Record<SignupIntent, RoleKey | null> = {
  shopper: null,
  seller: "individual_seller",
  vendor: "vendor",
  service: "service_provider",
};

async function grantRole(tx: Tx, userId: string, key: RoleKey) {
  const role = await tx.role.findUniqueOrThrow({ where: { key } });
  await tx.userRole.upsert({
    where: { userId_roleId: { userId, roleId: role.id } },
    create: { userId, roleId: role.id },
    update: {},
  });
}

async function uniqueStoreSlug(tx: Tx, name: string) {
  const base = slugify(name, 40) || "store";
  let slug = base;
  while (await tx.store.findUnique({ where: { slug }, select: { id: true } })) slug = `${base}-${slugSuffix()}`;
  return slug;
}

/**
 * Create the selling side of an account. Individual sellers are approved
 * immediately (their classifieds are moderated per listing); business vendors
 * and service providers enter the vendor application queue.
 */
export async function createSellerProfile(tx: Tx, userId: string, intent: Exclude<SignupIntent, "shopper">, storeName: string, city?: string) {
  const existing = await tx.vendor.findFirst({ where: { ownerId: userId, deletedAt: null } });
  if (existing) throw conflict("You already have a seller account.");
  const type = intent === "seller" ? "INDIVIDUAL" : intent === "vendor" ? "BUSINESS" : "SERVICE";
  const vendor = await tx.vendor.create({
    data: {
      ownerId: userId,
      type,
      status: type === "INDIVIDUAL" ? "APPROVED" : "PENDING",
      members: { create: { userId, role: "OWNER" } },
      settings: { create: {} },
      store: { create: { name: storeName, slug: await uniqueStoreSlug(tx, storeName), city } },
    },
  });
  const role = INTENT_ROLE[intent];
  if (role) await grantRole(tx, userId, role);
  return vendor;
}

async function issueToken(tx: Tx, userId: string, type: "EMAIL_VERIFY" | "PASSWORD_RESET", ttlMinutes: number) {
  // invalidate earlier unused tokens of the same type
  await tx.verificationToken.updateMany({ where: { userId, type, usedAt: null }, data: { usedAt: new Date() } });
  const token = newToken();
  await tx.verificationToken.create({
    data: { userId, type, tokenHash: sha256(token), expiresAt: new Date(Date.now() + ttlMinutes * 60_000) },
  });
  return token;
}

export async function signup(input: {
  name: string;
  email: string;
  password: string;
  intent: SignupIntent;
  storeName?: string;
  phone?: string;
}) {
  const exists = await db.user.findUnique({ where: { email: input.email }, select: { id: true } });
  if (exists) throw invalid("An account with this email already exists.", { email: ["An account with this email already exists."] });
  const passwordHash = await hashPassword(input.password);
  const created = await db.$transaction(async (tx) => {
    const user = await tx.user.create({
      data: { name: input.name, email: input.email, phone: input.phone || null, passwordHash, profile: { create: { displayName: input.name } } },
    });
    await grantRole(tx, user.id, "shopper");
    if (input.intent !== "shopper") {
      await createSellerProfile(tx, user.id, input.intent, input.storeName || `${input.name}'s shop`);
    }
    const token = await issueToken(tx, user.id, "EMAIL_VERIFY", 60 * 24);
    await tx.outboundMessage.create({
      data: {
        channel: "EMAIL",
        to: user.email,
        subject: "Verify your Vintology email",
        body: `Welcome to Vintology, ${user.name}!\n\nConfirm your email: ${APP_URL()}/verify-email?token=${token}`,
      },
    });
    return user;
  });
  kickOutbox();
  return created;
}

/** Returns the user id on success. Generic error on any failure (no user enumeration). */
export async function authenticate(email: string, password: string) {
  const user = await db.user.findUnique({ where: { email } });
  const generic = new AppError("INVALID_CREDENTIALS", "Email or password is incorrect.", 401);
  if (user?.lockedUntil && user.lockedUntil > new Date()) {
    throw new AppError("LOCKED", "Too many failed attempts. Try again in a few minutes or reset your password.", 423);
  }
  const ok = await verifyPassword(user?.passwordHash, password);
  if (!user || !ok) {
    if (user) {
      // Atomic increment: parallel guesses cannot outrun the lock by all
      // reading the same stale count.
      const rows = await db.$queryRaw<{ failedLoginCount: number }[]>`
        UPDATE "users" SET
          "failedLoginCount" = CASE WHEN "failedLoginCount" + 1 >= ${MAX_FAILED} THEN 0 ELSE "failedLoginCount" + 1 END,
          "lockedUntil" = CASE WHEN "failedLoginCount" + 1 >= ${MAX_FAILED}
            THEN now() + make_interval(mins => ${LOCK_MINUTES}) ELSE "lockedUntil" END
        WHERE "id" = ${user.id}
        RETURNING "failedLoginCount"`;
      const failed = rows[0]?.failedLoginCount === 0 ? MAX_FAILED : (rows[0]?.failedLoginCount ?? 1);
      if (failed >= MAX_FAILED) {
        await notifyUsers(db, [user.id], {
          category: "SECURITY",
          title: "Account temporarily locked",
          body: "We locked sign-in for 15 minutes after several failed attempts. If this wasn't you, reset your password.",
          email: true,
        });
      }
    }
    throw generic;
  }
  if (user.status !== "ACTIVE" || user.deletedAt) throw new AppError("SUSPENDED", "This account is not active. Contact support.", 403);
  await db.user.update({ where: { id: user.id }, data: { failedLoginCount: 0, lockedUntil: null, lastLoginAt: new Date() } });
  return user.id;
}

/**
 * Google sign-in (verified Firebase ID token, see server/auth/firebase.ts).
 * Returns the user id to start a session for.
 *  - A Google account already linked to a user signs that user in.
 *  - Otherwise, an existing account with the same (Google-verified) email is
 *    linked, except staff accounts and accounts with two-step sign-in, which
 *    keep signing in with their password.
 *  - Pre-hijacking defence: if that existing account never verified its email
 *    and has a password, the password may have been set by someone who does
 *    not own the address (registering the victim's email before they join).
 *    Linking Google then removes the password, revokes every session and
 *    notifies the owner, so only the verified Google identity can sign in
 *    until the owner deliberately sets a new password via reset.
 *  - Otherwise a new shopper account is created (no password; the owner can set
 *    one later with "Forgot password").
 */
export async function signInWithGoogle(g: GoogleIdentity) {
  const linked = await db.oAuthAccount.findUnique({
    where: { provider_providerAccountId: { provider: "google", providerAccountId: g.googleId } },
    select: { userId: true },
  });
  const user = linked
    ? await db.user.findUnique({ where: { id: linked.userId } })
    : await db.user.findUnique({ where: { email: g.email } });

  if (user) {
    if (user.status !== "ACTIVE" || user.deletedAt) throw new AppError("SUSPENDED", "This account is not active. Contact support.", 403);
    if (user.lockedUntil && user.lockedUntil > new Date()) {
      throw new AppError("LOCKED", "Too many failed attempts. Try again in a few minutes or reset your password.", 423);
    }
    const staff = await db.userRole.findFirst({ where: { userId: user.id, role: { isStaff: true } }, select: { userId: true } });
    if (staff || user.twoFactorEnabled) {
      throw new AppError("PASSWORD_REQUIRED", "This account signs in with its email and password. Google sign-in is not available for it.", 403);
    }
    const preHijackRisk = !user.emailVerifiedAt && !!user.passwordHash;
    await db.$transaction(async (tx) => {
      if (!linked) {
        await tx.oAuthAccount.create({ data: { userId: user.id, provider: "google", providerAccountId: g.googleId } });
        await audit(tx, { actorId: user.id, action: "auth.google_link", entityType: "user", entityId: user.id });
      }
      await tx.user.update({
        where: { id: user.id },
        data: {
          lastLoginAt: new Date(),
          failedLoginCount: 0,
          ...(user.emailVerifiedAt ? {} : { emailVerifiedAt: new Date() }),
          ...(preHijackRisk ? { passwordHash: null, lockedUntil: null } : {}),
        },
      });
      if (preHijackRisk) {
        await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
        await audit(tx, {
          actorId: user.id,
          action: "auth.google_link_password_removed",
          entityType: "user",
          entityId: user.id,
          after: { reason: "unverified password account linked to verified Google identity" },
        });
        await notifyUsers(tx, [user.id], {
          category: "SECURITY",
          title: "Your sign-in was secured",
          body: "You signed in with Google for the first time. Because this account's email had not been verified before, we removed its existing password and signed out all devices. Sign in with Google, or use Forgot password to set a new password. If this wasn't you, contact support@vintology.shop.",
          email: true,
        });
      }
    });
    if (preHijackRisk) kickOutbox();
    return user.id;
  }

  try {
    const created = await db.$transaction(async (tx) => {
      const u = await tx.user.create({
        data: {
          name: g.name,
          email: g.email,
          passwordHash: null,
          emailVerifiedAt: new Date(),
          lastLoginAt: new Date(),
          profile: { create: { displayName: g.name } },
          oauthAccounts: { create: { provider: "google", providerAccountId: g.googleId } },
        },
      });
      await grantRole(tx, u.id, "shopper");
      await audit(tx, { actorId: u.id, action: "auth.google_signup", entityType: "user", entityId: u.id });
      return u;
    });
    return created.id;
  } catch (e) {
    // two first sign-ins racing on the same email/Google account
    if (e && typeof e === "object" && "code" in e && (e as { code: unknown }).code === "P2002") throw conflict("Please try signing in with Google again.");
    throw e;
  }
}

export async function requestPasswordReset(email: string) {
  const user = await db.user.findUnique({ where: { email } });
  if (!user || user.status !== "ACTIVE") return; // silent: no enumeration
  await db.$transaction(async (tx) => {
    const token = await issueToken(tx, user.id, "PASSWORD_RESET", 30);
    await tx.outboundMessage.create({
      data: {
        channel: "EMAIL",
        to: user.email,
        subject: "Reset your Vintology password",
        body: `Reset your password (valid for 30 minutes): ${APP_URL()}/reset-password?token=${token}\n\nIf you didn't request this, ignore this email.`,
      },
    });
  });
  kickOutbox();
}

async function consumeToken(tx: Tx, token: string, type: "EMAIL_VERIFY" | "PASSWORD_RESET") {
  const row = await tx.verificationToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.type !== type || row.usedAt || row.expiresAt < new Date()) {
    throw new AppError("TOKEN_INVALID", "This link is invalid or has expired. Request a new one.", 400);
  }
  // single use, guarded against races
  const used = await tx.verificationToken.updateMany({ where: { id: row.id, usedAt: null }, data: { usedAt: new Date() } });
  if (used.count !== 1) throw new AppError("TOKEN_INVALID", "This link has already been used.", 400);
  return row.userId;
}

export async function resetPassword(token: string, newPassword: string) {
  // Validate the token before the expensive scrypt hash, so junk tokens
  // cannot be used to burn CPU. consumeToken re-checks inside the
  // transaction, so the single-use guarantee is unchanged.
  const row = await db.verificationToken.findUnique({ where: { tokenHash: sha256(token) } });
  if (!row || row.type !== "PASSWORD_RESET" || row.usedAt || row.expiresAt < new Date()) {
    throw new AppError("TOKEN_INVALID", "This link is invalid or has expired. Request a new one.", 400);
  }
  const passwordHash = await hashPassword(newPassword);
  await db.$transaction(async (tx) => {
    const userId = await consumeToken(tx, token, "PASSWORD_RESET");
    await tx.user.update({ where: { id: userId }, data: { passwordHash, failedLoginCount: 0, lockedUntil: null } });
    // sign out everywhere
    await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: new Date() } });
    await notifyUsers(tx, [userId], { category: "SECURITY", title: "Password changed", body: "Your password was reset and all sessions were signed out.", email: true });
  });
  kickOutbox();
}

export async function verifyEmail(token: string) {
  await db.$transaction(async (tx) => {
    const userId = await consumeToken(tx, token, "EMAIL_VERIFY");
    await tx.user.update({ where: { id: userId }, data: { emailVerifiedAt: new Date() } });
  });
}

export async function resendVerification(actor: Actor) {
  if (actor.emailVerified) return;
  await db.$transaction(async (tx) => {
    const token = await issueToken(tx, actor.userId, "EMAIL_VERIFY", 60 * 24);
    await tx.outboundMessage.create({
      data: { channel: "EMAIL", to: actor.email, subject: "Verify your Vintology email", body: `Confirm your email: ${APP_URL()}/verify-email?token=${token}` },
    });
  });
  kickOutbox();
}

export async function changePassword(actor: Actor, current: string, next: string, keepSessionId: string) {
  const user = await db.user.findUniqueOrThrow({ where: { id: actor.userId } });
  if (!(await verifyPassword(user.passwordHash, current))) throw invalid("Current password is incorrect.", { current: ["Current password is incorrect."] });
  const passwordHash = await hashPassword(next);
  await db.$transaction(async (tx) => {
    await tx.user.update({ where: { id: actor.userId }, data: { passwordHash } });
    await tx.session.updateMany({ where: { userId: actor.userId, revokedAt: null, id: { not: keepSessionId } }, data: { revokedAt: new Date() } });
    await notifyUsers(tx, [actor.userId], { category: "SECURITY", title: "Password changed", body: "Your password was changed. Other devices were signed out.", email: true });
  });
}

export async function listSessions(actor: Actor) {
  return db.session.findMany({
    where: { userId: actor.userId, revokedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { lastSeenAt: "desc" },
    select: { id: true, userAgent: true, ip: true, createdAt: true, lastSeenAt: true },
  });
}

export async function revokeSession(actor: Actor, sessionId: string) {
  // ownership is part of the where clause
  await db.session.updateMany({ where: { id: sessionId, userId: actor.userId }, data: { revokedAt: new Date() } });
}

export async function becomeSeller(actor: Actor, intent: Exclude<SignupIntent, "shopper">, storeName: string, city?: string) {
  // Selling requires a verified email. (Accounts created with a seller intent
  // at signup still get moderated listings and KYC-gated payouts; this gate
  // covers existing shoppers upgrading to selling.)
  if (!actor.emailVerified) throw invalid("Verify your email before setting up selling. We sent a verification link when you registered — you can resend it from your account page.");
  return db.$transaction(async (tx) => {
    const vendor = await createSellerProfile(tx, actor.userId, intent, storeName, city);
    await audit(tx, { actorId: actor.userId, action: "vendor.apply", entityType: "vendor", entityId: vendor.id, after: { type: vendor.type, status: vendor.status } });
    return vendor;
  });
}

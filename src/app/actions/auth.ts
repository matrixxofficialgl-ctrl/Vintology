"use server";

import { redirect } from "next/navigation";
import { clientIp, createSession, destroySession, getActor, getSession } from "@/server/auth/session";
import { requireActor } from "@/server/auth/actor";
import * as auth from "@/server/services/auth";
import { rateLimit } from "@/server/rate-limit";
import { invalid, runAction, type ActionResult } from "@/server/errors";
import { changePasswordSchema, forgotSchema, loginSchema, resetSchema, signupSchema } from "@/schemas/auth";
import { bool, safeNext, str } from "@/lib/utils";

export async function signupAction(_: ActionResult<unknown> | null, fd: FormData) {
  return runAction(async () => {
    await rateLimit("signup", await clientIp());
    const input = signupSchema.parse({
      name: str(fd, "name"),
      email: str(fd, "email"),
      password: fd.get("password"),
      intent: str(fd, "intent") ?? "shopper",
      storeName: str(fd, "storeName"),
      phone: str(fd, "phone") ?? "",
      acceptTerms: bool(fd, "acceptTerms"),
    });
    const user = await auth.signup(input);
    await createSession(user.id, false);
    redirect(input.intent === "shopper" ? safeNext(str(fd, "next"), "/account?welcome=1") : "/seller?welcome=1");
  });
}

export async function loginAction(_: ActionResult<unknown> | null, fd: FormData) {
  return runAction(async () => {
    const input = loginSchema.parse({ email: str(fd, "email"), password: fd.get("password"), remember: bool(fd, "remember") });
    await rateLimit("login", `${await clientIp()}:${input.email}`);
    const userId = await auth.authenticate(input.email, input.password);
    await createSession(userId, input.remember);
    redirect(safeNext(str(fd, "next"), "/account"));
  });
}

export async function logoutAction() {
  await destroySession();
  redirect("/");
}

export async function forgotPasswordAction(_: ActionResult<unknown> | null, fd: FormData) {
  return runAction(async () => {
    const { email } = forgotSchema.parse({ email: str(fd, "email") });
    await rateLimit("passwordReset", `${await clientIp()}:${email}`);
    await auth.requestPasswordReset(email);
  }, "If an account exists for that email, we've sent a reset link.");
}

export async function resetPasswordAction(_: ActionResult<unknown> | null, fd: FormData) {
  return runAction(async () => {
    const input = resetSchema.parse({ token: str(fd, "token"), password: fd.get("password"), confirm: fd.get("confirm") });
    await auth.resetPassword(input.token, input.password);
    redirect("/login?reset=1");
  });
}

export async function changePasswordAction(_: ActionResult<unknown> | null, fd: FormData) {
  return runAction(async () => {
    const actor = requireActor(await getActor());
    const session = await getSession();
    const input = changePasswordSchema.parse({ current: fd.get("current"), password: fd.get("password"), confirm: fd.get("confirm") });
    await auth.changePassword(actor, input.current, input.password, session!.id);
  }, "Password updated. Other devices were signed out.");
}

export async function revokeSessionAction(_: ActionResult<unknown> | null, fd: FormData) {
  return runAction(async () => {
    const actor = requireActor(await getActor());
    await auth.revokeSession(actor, String(fd.get("sessionId")));
  }, "Device signed out.");
}

export async function resendVerificationAction() {
  return runAction(async () => {
    const actor = requireActor(await getActor());
    await auth.resendVerification(actor);
  }, "Verification email sent.");
}

export async function becomeSellerAction(_: ActionResult<unknown> | null, fd: FormData) {
  return runAction(async () => {
    const actor = requireActor(await getActor());
    const intent = str(fd, "intent");
    if (intent !== "seller" && intent !== "vendor" && intent !== "service") throw invalid("Choose how you want to sell.");
    const storeName = str(fd, "storeName") ?? `${actor.name}'s shop`;
    await auth.becomeSeller(actor, intent, storeName.slice(0, 60), str(fd, "city"));
    redirect(safeNext(str(fd, "next"), "/seller?welcome=1"));
  });
}

export async function verifyEmailAction(_: ActionResult<unknown> | null, fd: FormData) {
  return runAction(async () => {
    await auth.verifyEmail(String(fd.get("token") ?? ""));
  }, "Email verified — thank you!");
}

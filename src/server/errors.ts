/**
 * Centralised error types. Services throw these; server actions convert them
 * into `{ ok: false, error }` results with safe, user-facing messages.
 */
import { ZodError } from "zod";
import { BargainRuleError } from "@/domain/bargain";

export class AppError extends Error {
  constructor(
    public code: string,
    message: string,
    public status = 400,
    public fieldErrors?: Record<string, string[]>,
  ) {
    super(message);
  }
}

export const notFound = (what = "Resource") => new AppError("NOT_FOUND", `${what} not found.`, 404);
export const forbidden = (msg = "You don't have permission to do that.") => new AppError("FORBIDDEN", msg, 403);
export const unauthenticated = () => new AppError("UNAUTHENTICATED", "Please sign in to continue.", 401);
export const conflict = (msg: string) => new AppError("CONFLICT", msg, 409);
export const invalid = (msg: string, fieldErrors?: Record<string, string[]>) => new AppError("INVALID", msg, 422, fieldErrors);

export type ActionResult<T = undefined> =
  | { ok: true; data: T; message?: string }
  | { ok: false; error: string; code: string; fieldErrors?: Record<string, string[]> };

/** Normalise any thrown error into a safe ActionResult. Unknown errors are logged, never leaked. */
export function toActionError(e: unknown): Extract<ActionResult, { ok: false }> {
  if (e instanceof AppError) return { ok: false, error: e.message, code: e.code, fieldErrors: e.fieldErrors };
  if (e instanceof ZodError) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of e.issues) {
      const key = issue.path.join(".") || "_";
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return { ok: false, error: "Please check the highlighted fields.", code: "INVALID", fieldErrors };
  }
  if (e instanceof BargainRuleError) return { ok: false, error: e.message, code: e.code };
  // Re-throw Next.js control-flow errors (redirect/notFound) — they must propagate.
  if (e && typeof e === "object" && "digest" in e && typeof (e as { digest: unknown }).digest === "string") {
    const digest = (e as { digest: string }).digest;
    if (digest.startsWith("NEXT_REDIRECT") || digest.startsWith("NEXT_HTTP_ERROR")) throw e;
  }
  console.error("[vintology] unexpected error", e);
  return { ok: false, error: "Something went wrong. Please try again.", code: "INTERNAL" };
}

export async function runAction<T>(fn: () => Promise<T>, message?: string): Promise<ActionResult<T>> {
  try {
    return { ok: true, data: await fn(), message };
  } catch (e) {
    return toActionError(e);
  }
}

import "server-only";

/**
 * Payment kill-switch / launch gate.
 *
 * PAYMENTS_ENABLED="true"  -> payments on (explicit sign-off)
 * PAYMENTS_ENABLED="false" -> payments off (maintenance / incident)
 * unset                    -> on everywhere EXCEPT a production deploy that
 *                             is not staging: live production must explicitly
 *                             set PAYMENTS_ENABLED=true after P0 sign-off, so
 *                             a fresh production deploy can never take money
 *                             by accident.
 * Any other value fails closed (off) rather than guessing.
 *
 * This gates NEW payments only (checkout, hosted-payment retry, method
 * listing). Webhooks, refunds, dispute resolution and reconciliation of
 * existing payments must keep working while it is off.
 */
export const PAYMENTS_DISABLED_MESSAGE =
  "Payments are temporarily unavailable while we carry out maintenance. Please try again shortly — no money has been taken.";

export function paymentsEnabled(
  env: { PAYMENTS_ENABLED?: string; NODE_ENV?: string; VT_ENV?: string } = process.env,
): boolean {
  const flag = env.PAYMENTS_ENABLED?.trim().toLowerCase();
  if (flag === "true") return true;
  if (flag === "false") return false;
  if (flag) return false; // unrecognised value: fail closed
  return !(env.NODE_ENV === "production" && env.VT_ENV !== "staging");
}

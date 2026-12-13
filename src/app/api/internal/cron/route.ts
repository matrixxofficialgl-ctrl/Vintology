import { onCloudflare } from "@/server/db";
import { deliverOutbox } from "@/server/services/outbox";
import { expireStaleOffers } from "@/server/services/offers";
import { autoCompleteDelivered } from "@/server/services/orders";
import { sweepRateLimits } from "@/server/rate-limit";
import { sweepAssistantUsage } from "@/server/services/assistant";
import { recomputeAll, runReputationSync } from "@/server/services/reputation";
import { expireUnpaidOrders, reconcilePendingPayments } from "@/server/services/payments";
import { sweepAnalytics } from "@/server/services/analytics";

/**
 * Scheduled maintenance, called in-process by the Worker's cron trigger
 * (cf/worker.mjs) every minute. It carries a single-use random token that only
 * exists in the isolate's memory during that call, so outside requests always
 * get 404. Disabled entirely off Cloudflare (use `npm run jobs` there).
 */
export async function POST(req: Request) {
  if (!onCloudflare) return new Response("Not found", { status: 404 });
  const tokens = (globalThis as { __VT_CRON_TOKENS?: Set<string> }).__VT_CRON_TOKENS;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!given || !tokens?.has(given)) return new Response("Not found", { status: 404 });

  const started = Date.now();
  const now = new Date();
  const result: Record<string, number | string> = {};
  const reputation: [string, () => Promise<number>][] = [];
  if (now.getUTCHours() === 3 && now.getUTCMinutes() === 0) reputation.push(["reputationRecomputedAll", () => recomputeAll()]);
  else if (now.getUTCMinutes() % 15 === 0) reputation.push(["reputationSubjectsUpdated", () => runReputationSync()]);
  for (const [name, job] of [
    ...reputation,
    ["paymentsReconciled", () => reconcilePendingPayments()],
    ["ordersExpired", () => expireUnpaidOrders()],
    ["emailsSent", () => deliverOutbox(50)],
    ["offersExpired", () => expireStaleOffers()],
    ["ordersCompleted", () => autoCompleteDelivered(7)],
    ["rateLimitsSwept", () => sweepRateLimits()],
    ["aiUsageSwept", () => sweepAssistantUsage()],
    ["analyticsSwept", () => sweepAnalytics()],
  ] as const) {
    try {
      result[name] = await job();
    } catch (e) {
      console.error(`[cron] ${name} failed`, e);
      result[name] = "error";
    }
  }
  result.ms = Date.now() - started;
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

/**
 * Single scheduled-maintenance runner shared by every runtime:
 * Cloudflare cron route, AWS Lambda (jobs-handler), and scripts/jobs.ts.
 * Each job is isolated — one failure never blocks the rest. All jobs are
 * idempotent and safe to run concurrently with the web app.
 */
import { db } from "./db";
import { deliverOutbox } from "./services/outbox";
import { expireStaleOffers } from "./services/offers";
import { autoCompleteDelivered } from "./services/orders";
import { sweepRateLimits } from "./rate-limit";
import { sweepAssistantUsage } from "./services/assistant";
import { recomputeAll, runReputationSync } from "./services/reputation";
import { expireUnpaidOrders, reconcilePendingPayments } from "./services/payments";
import { chatJobs } from "./services/live-chat";
import { sweepAnalytics } from "./services/analytics";
import { syncPromotions } from "./services/promotions";
import { processEmails, sendReplies } from "./services/email-support";

/** The admin setting wins; the environment variable is the fallback until one is saved. */
async function autoCompleteDays() {
  const saved = (await db.platformSetting.findUnique({ where: { key: "orders.autoCompleteDays" } }))?.value;
  const days = Number(saved ?? process.env.VT_AUTO_COMPLETE_DAYS ?? 7);
  return days >= 1 ? days : 7; // never cut buyer protection to nothing by a typo
}

export async function runJobs(now = new Date()): Promise<Record<string, number | string>> {
  const started = Date.now();
  const result: Record<string, number | string> = {};
  const reputation: [string, () => Promise<number>][] = [];
  if (now.getUTCHours() === 3 && now.getUTCMinutes() === 0) reputation.push(["reputationRecomputedAll", () => recomputeAll()]);
  else if (now.getUTCMinutes() % 15 === 0) reputation.push(["reputationSubjectsUpdated", () => runReputationSync()]);
  for (const [name, job] of [
    ...reputation,
    ["paymentsReconciled", () => reconcilePendingPayments()],
    ["ordersExpired", () => expireUnpaidOrders()],
    ["emailsSent", () => deliverOutbox(50)],
    ["supportEmailsRead", () => processEmails()],
    ["supportRepliesSent", () => sendReplies()],
    ["chatsLookedAfter", () => chatJobs()],
    ["promotionsChanged", () => syncPromotions()],
    ["offersExpired", () => expireStaleOffers()],
    ["ordersCompleted", async () => autoCompleteDelivered(await autoCompleteDays())],
    ["rateLimitsSwept", () => sweepRateLimits()],
    ["aiUsageSwept", () => sweepAssistantUsage()],
    ["analyticsSwept", () => sweepAnalytics()],
  ] as const) {
    try {
      result[name] = await job();
    } catch (e) {
      console.error(`[jobs] ${name} failed`, e);
      result[name] = "error";
    }
  }
  result.ms = Date.now() - started;
  return result;
}

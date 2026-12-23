/**
 * Single scheduled-maintenance runner shared by every runtime:
 * Cloudflare cron route, AWS Lambda (jobs-handler), and scripts/jobs.ts.
 * Each job is isolated — one failure never blocks the rest. All jobs are
 * idempotent and safe to run concurrently with the web app.
 */
import { deliverOutbox } from "./services/outbox";
import { expireStaleOffers } from "./services/offers";
import { autoCompleteDelivered } from "./services/orders";
import { sweepRateLimits } from "./rate-limit";
import { sweepAssistantUsage } from "./services/assistant";
import { recomputeAll, runReputationSync } from "./services/reputation";
import { expireUnpaidOrders, reconcilePendingPayments } from "./services/payments";
import { sweepAnalytics } from "./services/analytics";

export async function runJobs(now = new Date()): Promise<Record<string, number | string>> {
  const started = Date.now();
  const result: Record<string, number | string> = {};
  const reputation: [string, () => Promise<number>][] = [];
  if (now.getUTCHours() === 3 && now.getUTCMinutes() === 0) reputation.push(["reputationRecomputedAll", () => recomputeAll()]);
  else if (now.getUTCMinutes() % 15 === 0) reputation.push(["reputationSubjectsUpdated", () => runReputationSync()]);
  const days = Number(process.env.VT_AUTO_COMPLETE_DAYS ?? 7);
  for (const [name, job] of [
    ...reputation,
    ["paymentsReconciled", () => reconcilePendingPayments()],
    ["ordersExpired", () => expireUnpaidOrders()],
    ["emailsSent", () => deliverOutbox(50)],
    ["offersExpired", () => expireStaleOffers()],
    ["ordersCompleted", () => autoCompleteDelivered(days)],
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

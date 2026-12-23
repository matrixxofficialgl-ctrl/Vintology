/**
 * Lambda entrypoint for scheduled maintenance jobs (EventBridge via SST
 * Cron). Same idempotent jobs as scripts/jobs.ts --once.
 */
import { expireStaleOffers } from "./services/offers";
import { autoCompleteDelivered } from "./services/orders";
import { expireUnpaidOrders, reconcilePendingPayments } from "./services/payments";
import { sweepAssistantUsage } from "./services/assistant";
import { sweepRateLimits } from "./rate-limit";

export async function handler() {
  const started = Date.now();
  const reconciled = await reconcilePendingPayments();
  const unpaid = await expireUnpaidOrders();
  const expired = await expireStaleOffers();
  const completed = await autoCompleteDelivered(Number(process.env.VT_AUTO_COMPLETE_DAYS ?? 7));
  const aiUsageSwept = await sweepAssistantUsage();
  const rateLimitsSwept = await sweepRateLimits();
  console.log(
    `[jobs ${new Date().toISOString()}] expired offers: ${expired}, auto-completed orders: ${completed}, payments checked: ${reconciled}, unpaid orders released: ${unpaid}, ai usage swept: ${aiUsageSwept}, rate limits swept: ${rateLimitsSwept} (${Date.now() - started} ms)`,
  );
  return { ok: true };
}

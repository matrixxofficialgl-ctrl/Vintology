/**
 * Scheduled maintenance jobs.
 *
 *   npm run jobs            # loop every 5 minutes (dev / single-instance deploys)
 *   npm run jobs -- --once  # run once and exit (for cron, Kubernetes CronJob, etc.)
 *
 * Every job is idempotent and safe to run concurrently with the web app:
 * state changes go through the same guarded service functions.
 */
import "dotenv/config";
import { db } from "@/server/db";
import { expireStaleOffers } from "@/server/services/offers";
import { autoCompleteDelivered } from "@/server/services/orders";
import { expireUnpaidOrders, reconcilePendingPayments } from "@/server/services/payments";

const INTERVAL_MS = Number(process.env.VT_JOBS_INTERVAL_MS ?? 5 * 60_000);
const AUTO_COMPLETE_DAYS = Number(process.env.VT_AUTO_COMPLETE_DAYS ?? 7);

async function runOnce() {
  const started = Date.now();
  const reconciled = await reconcilePendingPayments();
  const unpaid = await expireUnpaidOrders();
  const expired = await expireStaleOffers();
  const completed = await autoCompleteDelivered(AUTO_COMPLETE_DAYS);
  console.log(`[jobs ${new Date().toISOString()}] expired offers: ${expired}, auto-completed orders: ${completed}, payments checked: ${reconciled}, unpaid orders released: ${unpaid} (${Date.now() - started} ms)`);
}

async function main() {
  if (process.argv.includes("--once")) {
    await runOnce();
    return;
  }
  for (;;) {
    await runOnce().catch((e) => console.error("[jobs] run failed", e));
    await new Promise((r) => setTimeout(r, INTERVAL_MS));
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exitCode = 1;
  })
  .finally(() => db.$disconnect());

/**
 * Lambda entrypoint for scheduled maintenance jobs (EventBridge via SST
 * Cron). Same idempotent jobs as scripts/jobs.ts --once.
 */
import { expireStaleOffers } from "./services/offers";
import { autoCompleteDelivered } from "./services/orders";
import { expireUnpaidOrders, reconcilePendingPayments } from "./services/payments";

export async function handler() {
  const started = Date.now();
  const reconciled = await reconcilePendingPayments();
  const unpaid = await expireUnpaidOrders();
  const expired = await expireStaleOffers();
  const completed = await autoCompleteDelivered(Number(process.env.VT_AUTO_COMPLETE_DAYS ?? 7));
  console.log(
    `[jobs ${new Date().toISOString()}] expired offers: ${expired}, auto-completed orders: ${completed}, payments checked: ${reconciled}, unpaid orders released: ${unpaid} (${Date.now() - started} ms)`,
  );
  return { ok: true };
}

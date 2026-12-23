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
import { runJobs } from "@/server/jobs";

const INTERVAL_MS = Number(process.env.VT_JOBS_INTERVAL_MS ?? 5 * 60_000);

async function runOnce() {
  const result = await runJobs();
  console.log(`[jobs ${new Date().toISOString()}]`, JSON.stringify(result));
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

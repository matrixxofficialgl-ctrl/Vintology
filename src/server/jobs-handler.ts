/** Lambda entrypoint for scheduled jobs (EventBridge via SST Cron). */
import { runJobs } from "./jobs";

export async function handler() {
  const result = await runJobs();
  console.log(`[jobs ${new Date().toISOString()}]`, JSON.stringify(result));
  return { ok: true, ...result };
}

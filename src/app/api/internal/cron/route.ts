import { onCloudflare } from "@/server/db";
import { runJobs } from "@/server/jobs";

/**
 * Scheduled maintenance, called in-process by the Worker's cron trigger
 * (cf/worker.mjs) every 30 minutes. It carries a single-use random token that only
 * exists in the isolate's memory during that call, so outside requests always
 * get 404. Disabled entirely off Cloudflare (use `npm run jobs` there).
 */
export async function POST(req: Request) {
  if (!onCloudflare) return new Response("Not found", { status: 404 });
  const tokens = (globalThis as { __VT_CRON_TOKENS?: Set<string> }).__VT_CRON_TOKENS;
  const given = req.headers.get("authorization")?.replace(/^Bearer /, "") ?? "";
  if (!given || !tokens?.has(given)) return new Response("Not found", { status: 404 });
  const result = await runJobs();
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

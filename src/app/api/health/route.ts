/** Liveness probe for uptime checks / load balancers. No DB hit, no data. */
export function GET() {
  return Response.json(
    { ok: true, service: "vintology", env: process.env.VT_ENV ?? process.env.NODE_ENV ?? "unknown" },
    { headers: { "cache-control": "no-store" } },
  );
}

import { readBodyCapped } from "@/server/body";
/**
 * Receives Content-Security-Policy violation reports (report-uri / report-to,
 * set in cf/worker.mjs) and logs a short, sanitised line to Workers logs.
 * Nothing is stored; URLs are reduced to origin + path so tokens in query
 * strings never reach the logs. Always 204, so it can't be used to probe.
 */
type Report = { "document-uri"?: string; documentURL?: string; "blocked-uri"?: string; blockedURL?: string; "violated-directive"?: string; effectiveDirective?: string; "effective-directive"?: string; disposition?: string; "source-file"?: string; sourceFile?: string; "line-number"?: number; lineNumber?: number };

const clean = (u?: string) => {
  if (!u) return "";
  try {
    const url = new URL(u);
    return `${url.origin}${url.pathname}`.slice(0, 200);
  } catch {
    return u.slice(0, 40); // "inline", "eval", "data", …
  }
};

export async function POST(req: Request) {
  const len = Number(req.headers.get("content-length") ?? 0);
  if (len > 16_384) return new Response(null, { status: 204 });
  let reports: Report[] = [];
  try {
    const raw = (await readBodyCapped(req, 16_384)) ?? "";
    const json = JSON.parse(raw) as unknown;
    if (Array.isArray(json)) reports = json.slice(0, 10).map((r: { body?: Report }) => r?.body ?? {}); // Reporting API batch
    else if (json && typeof json === "object" && "csp-report" in json) reports = [(json as { "csp-report": Report })["csp-report"]];
  } catch {
    return new Response(null, { status: 204 });
  }
  for (const r of reports) {
    console.warn(
      "[csp] violation",
      JSON.stringify({
        page: clean(r["document-uri"] ?? r.documentURL),
        blocked: clean(r["blocked-uri"] ?? r.blockedURL),
        directive: (r["effective-directive"] ?? r.effectiveDirective ?? r["violated-directive"] ?? "").slice(0, 60),
        source: clean(r["source-file"] ?? r.sourceFile),
        line: r["line-number"] ?? r.lineNumber ?? null,
      }),
    );
  }
  return new Response(null, { status: 204 });
}

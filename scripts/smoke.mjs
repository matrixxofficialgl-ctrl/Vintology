/**
 * HTTP smoke test for a deployed environment (no browser, no dependencies).
 *
 *   node scripts/smoke.mjs https://vintology.shop
 *   node scripts/smoke.mjs https://vintology-staging.<sub>.workers.dev --staging [--basic <token>]
 *
 * Checks public pages answer, security headers (nonce CSP, HSTS, framing),
 * that private areas don't leak to guests, that internal endpoints are closed,
 * that payment webhooks reject unsigned calls, and SEO basics. Retries 5xx
 * a few times (Workers CPU limits on cold isolates). Exit code 1 on failure.
 */
const args = process.argv.slice(2);
const flag = (name, hasValue = true) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const v = hasValue ? args[i + 1] : true;
  args.splice(i, hasValue ? 2 : 1);
  return v;
};
const staging = !!flag("--staging", false);
const basic = flag("--basic");
const base = (args[0] ?? "").replace(/\/$/, "");
if (!base) {
  console.error("Usage: node scripts/smoke.mjs <base-url> [--staging] [--basic token]");
  process.exit(2);
}
const auth = basic ? { authorization: `Basic ${Buffer.from(`smoke:${basic}`).toString("base64")}` } : {};

let failures = 0;
const ok = (cond, label, detail = "") => {
  console.log(`${cond ? "✓" : "✗"} ${label}${!cond && detail ? `  (${detail})` : ""}`);
  if (!cond) failures++;
};

async function get(path, init = {}) {
  let res;
  for (let i = 0; i < 4; i++) {
    res = await fetch(base + path, { redirect: "manual", ...init, headers: { "user-agent": "vintology-smoke/1", ...auth, ...(init.headers ?? {}) } });
    if (res.status < 500 || init.method === "POST") break;
    await new Promise((r) => setTimeout(r, 1500));
  }
  return { res, body: await res.text() };
}

// ---- public pages
for (const p of ["/", "/search", "/categories", "/stores", "/deals", "/bargain", "/services", "/classifieds", "/sell", "/about", "/trust", "/help", "/login", "/register", "/forgot-password", "/terms", "/privacy", "/cookie-policy"]) {
  const { res, body } = await get(p);
  ok(res.status === 200 && body.includes("</html>"), `GET ${p} → 200`, `got ${res.status}`);
}
const nf = await get("/this-page-does-not-exist");
ok(nf.res.status === 404, "unknown page → 404", `got ${nf.res.status}`);

// ---- security headers on HTML
const home = await get("/");
const h = home.res.headers;
const csp = h.get("content-security-policy") ?? "";
const nonce = csp.match(/'nonce-([^']+)'/)?.[1];
ok(!!nonce, "CSP uses a per-request nonce for scripts", csp.slice(0, 80));
ok(!/script-src[^;]*'unsafe-inline'/.test(csp), "CSP script-src has no 'unsafe-inline'");
ok(/frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && /base-uri 'self'/.test(csp), "CSP blocks framing, plugins and <base> hijacking");
if (nonce) {
  const scripts = [...home.body.matchAll(/<script\b[^>]*>/g)].map((m) => m[0]).filter((t) => !/type="application\/(ld\+)?json"/.test(t));
  ok(scripts.length > 0 && scripts.every((t) => t.includes(`nonce="${nonce}"`)), "every <script> on / carries this response's nonce", `${scripts.filter((t) => !t.includes(nonce)).length} without`);
  const again = await get("/");
  ok(again.res.headers.get("content-security-policy") !== csp, "nonce changes on every request");
}
ok((h.get("strict-transport-security") ?? "").includes("max-age="), "HSTS header");
ok(h.get("x-content-type-options") === "nosniff", "X-Content-Type-Options: nosniff");
ok(h.get("x-frame-options") === "DENY", "X-Frame-Options: DENY");
ok(!!h.get("referrer-policy"), "Referrer-Policy header");
ok(!h.get("x-powered-by"), "no X-Powered-By header");

// ---- private areas don't leak to guests
for (const p of ["/admin", "/admin/payments", "/seller", "/account", "/checkout"]) {
  const { res, body } = await get(p);
  const leaked = /Recent webhook events|Gross merchandise value|Commission earned|Available balance/.test(body);
  ok(!leaked && (res.status === 200 || (res.status >= 300 && res.status < 400) || res.status === 404), `guest can't see ${p}`, leaked ? "private content in response" : `status ${res.status}`);
}

// ---- internal endpoints closed, webhooks authenticated
const cron = await get("/api/internal/cron", { method: "POST" });
ok(cron.res.status === 404, "cron endpoint is not reachable from outside", `got ${cron.res.status}`);
const hook = await get("/api/payments/webhook/safepay", { method: "POST", body: JSON.stringify({ token: "evt_smoke", type: "payment.succeeded", data: { tracker: "track_smoke" } }), headers: { "content-type": "application/json" } });
ok(hook.res.status === 401, "unsigned Safepay webhook → 401", `got ${hook.res.status}`);
const report = await get("/api/csp-report", { method: "POST", body: "{}", headers: { "content-type": "application/csp-report" } });
ok(report.res.status === 204, "CSP report endpoint → 204", `got ${report.res.status}`);

// ---- SEO basics
const robots = await get("/robots.txt");
const sitemap = await get("/sitemap.xml");
if (staging) {
  ok((home.res.headers.get("x-robots-tag") ?? "").includes("noindex"), "staging: X-Robots-Tag noindex");
} else {
  ok(robots.res.status === 200 && /Sitemap:/i.test(robots.body), "robots.txt lists the sitemap");
  ok(sitemap.res.status === 200 && sitemap.body.includes("<urlset"), "sitemap.xml is served");
  ok(!(home.res.headers.get("x-robots-tag") ?? "").includes("noindex"), "production is indexable");
  ok(/<link rel="canonical"/.test(home.body) || /<meta name="description"/.test(home.body), "home has description/canonical metadata");
}

console.log(failures ? `\n${failures} check(s) failed` : "\nAll smoke checks passed");
process.exit(failures ? 1 : 0);

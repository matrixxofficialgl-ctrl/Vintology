import "server-only";
import { randomBytes, createHash } from "node:crypto";
import { headers } from "next/headers";
import { after } from "next/server";
import { db, onCloudflare } from "@/server/db";
import { clientIpFrom } from "@/server/auth/client-ip";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { forbidden } from "@/server/errors";

/**
 * First-party, cookieless, aggregate-only analytics (sellers' visitors and
 * conversion, the marketplace funnel).
 *
 * Privacy: nothing that identifies a person is stored. Unique visitors are
 * counted with sha256(salt + IP + user agent), where the salt is random per
 * day. Salts and hashes are deleted once the day is over (cron), after which
 * the daily counts can't be linked back to anyone. No cookies, no third parties.
 *
 * Analytics must never break a page or a purchase: every write is best-effort,
 * and page views are recorded after the response (Workers waitUntil via after()).
 */

export type Metric = "visitors" | "page_view" | "listing_view" | "store_view" | "search" | "add_to_cart" | "checkout_view" | "order_placed";

const BOT = /bot|crawl|spider|slurp|preview|headless|lighthouse|pagespeed|monitor|uptime|curl|wget|python|httpclient|okhttp|node-fetch|axios|go-http|java\/|facebookexternalhit|whatsapp|embedly|scrapy/i;
const TZ = "Asia/Karachi";

/** Calendar day (YYYY-MM-DD) in the marketplace's time zone. */
export function analyticsDay(d = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}
const asDate = (day: string) => new Date(`${day}T00:00:00Z`);
const vendorDim = (vendorId: string) => `v:${vendorId}`;

// per-isolate cache of today's salt (a cache, not state: the DB row is the source of truth)
const saltCache = new Map<string, string>();
async function saltFor(day: string) {
  const hit = saltCache.get(day);
  if (hit) return hit;
  await db.$executeRaw`INSERT INTO analytics_salts (day, salt) VALUES (${asDate(day)}::date, ${randomBytes(32).toString("base64")}) ON CONFLICT (day) DO NOTHING`;
  const row = await db.analyticsSalt.findUnique({ where: { day: asDate(day) } });
  if (!row) throw new Error("analytics salt missing");
  saltCache.clear();
  saltCache.set(day, row.salt);
  return row.salt;
}

/**
 * One statement: count the metric(s), and count a unique visitor for each scope
 * the first time this visitor is seen today.
 */
async function write(day: string, metrics: { metric: Metric; dimension: string }[], visitor?: { hash: string; scopes: string[] }) {
  const ms = metrics.map((m) => m.metric);
  const ds = metrics.map((m) => m.dimension);
  const scopes = visitor?.scopes ?? [];
  await db.$executeRaw`
    WITH v AS (
      INSERT INTO analytics_visitors (day, scope, hash)
      SELECT ${asDate(day)}::date, s, ${visitor?.hash ?? ""} FROM unnest(${scopes}::text[]) AS s
      ON CONFLICT DO NOTHING
      RETURNING scope
    )
    INSERT INTO analytics_daily (day, metric, dimension, count, "updatedAt")
    SELECT ${asDate(day)}::date, m, d, 1, now() FROM unnest(${ms}::text[], ${ds}::text[]) AS t(m, d)
    UNION ALL
    SELECT ${asDate(day)}::date, 'visitors', scope, 1, now() FROM v
    ON CONFLICT (day, metric, dimension) DO UPDATE SET count = analytics_daily.count + 1, "updatedAt" = now()`;
}

/** Records an event that isn't a page view (add to cart, order placed). Best-effort. */
export async function recordEvent(metric: Metric, vendorIds: string[] = []) {
  try {
    const dims = [{ metric, dimension: "" }, ...[...new Set(vendorIds)].map((v) => ({ metric, dimension: vendorDim(v) }))];
    await write(analyticsDay(), dims);
  } catch (e) {
    console.error("[analytics] event not recorded", metric, e instanceof Error ? e.message : e);
  }
}

/** Bots, link previews, monitors and scripted clients aren't visitors. */
export const isBot = (ua: string) => !ua || BOT.test(ua);

/**
 * Counts one page view (and a unique visitor, once per day per scope).
 * `vendorId` attributes the view to a seller, unless the viewer works for that seller.
 */
export async function recordPageView(metric: Metric, v: { ip: string; ua: string; vendorId?: string | null; viewerVendorIds?: string[] }) {
  if (isBot(v.ua)) return false;
  const vendorId = v.vendorId && !v.viewerVendorIds?.includes(v.vendorId) ? v.vendorId : null;
  const day = analyticsDay();
  const hash = createHash("sha256").update(`${await saltFor(day)}|${v.ip}|${v.ua}`).digest("base64url");
  const metrics: { metric: Metric; dimension: string }[] = [{ metric: "page_view", dimension: "" }];
  if (metric !== "page_view") metrics.push({ metric, dimension: "" });
  if (vendorId) metrics.push({ metric, dimension: vendorDim(vendorId) });
  await write(day, metrics, { hash, scopes: vendorId ? ["", vendorDim(vendorId)] : [""] });
  return true;
}

/**
 * Page-view tracking for server components: reads the request, then records
 * after the response is sent (Workers waitUntil), so it never slows or breaks the page.
 * Skips bots, prefetches and sellers looking at their own shop.
 */
export async function trackView(metric: Metric, opts: { vendorId?: string | null; actor?: Actor | null } = {}) {
  if (process.env.VT_DISABLE_ANALYTICS === "1") return;
  const h = await headers();
  const ua = h.get("user-agent") ?? "";
  if (isBot(ua)) return;
  if (h.get("next-router-prefetch") || h.get("sec-purpose")?.includes("prefetch") || h.get("purpose") === "prefetch") return;
  const view = { ip: clientIpFrom(h, onCloudflare) ?? "", ua, vendorId: opts.vendorId, viewerVendorIds: opts.actor?.vendorIds };
  after(async () => {
    try {
      await recordPageView(metric, view);
    } catch (e) {
      console.error("[analytics] view not recorded", e instanceof Error ? e.message : e);
    }
  });
}

/** Cron: forget yesterday's salts and visitor hashes (only the daily counts remain). */
export async function sweepAnalytics() {
  const today = asDate(analyticsDay());
  const a = await db.analyticsVisitor.deleteMany({ where: { day: { lt: today } } });
  const b = await db.analyticsSalt.deleteMany({ where: { day: { lt: today } } });
  return a.count + b.count;
}

// ------------------------------------------------------------------ reports

type Series = { day: string; visitors: number; views: number; orders: number };

async function series(dimension: string, viewMetric: Metric[], days: number): Promise<{ series: Series[]; totals: { visitors: number; views: number; carts: number; orders: number } }> {
  const end = analyticsDay();
  const start = analyticsDay(new Date(Date.now() - (days - 1) * 86_400_000));
  const rows = await db.analyticsDaily.findMany({
    where: { dimension, day: { gte: asDate(start), lte: asDate(end) }, metric: { in: ["visitors", "add_to_cart", "order_placed", ...viewMetric] } },
  });
  const byDay = new Map<string, Series>();
  for (let i = days - 1; i >= 0; i--) {
    const day = analyticsDay(new Date(Date.now() - i * 86_400_000));
    byDay.set(day, { day, visitors: 0, views: 0, orders: 0 });
  }
  const totals = { visitors: 0, views: 0, carts: 0, orders: 0 };
  for (const r of rows) {
    const s = byDay.get(r.day.toISOString().slice(0, 10));
    if (r.metric === "visitors") {
      totals.visitors += r.count;
      if (s) s.visitors += r.count;
    } else if (r.metric === "add_to_cart") totals.carts += r.count;
    else if (r.metric === "order_placed") {
      totals.orders += r.count;
      if (s) s.orders += r.count;
    } else {
      totals.views += r.count;
      if (s) s.views += r.count;
    }
  }
  return { series: [...byDay.values()], totals };
}

const rate = (num: number, den: number) => (den > 0 ? Math.round((num / den) * 1000) / 10 : null);

/** A seller's visitors, views and conversion (orders ÷ unique visitors). Daily visitor counts are summed, so a returning visitor counts once per day. */
export async function vendorAnalytics(actor: Actor, vendorId: string, days = 30) {
  if (!actor.vendorIds.includes(vendorId) && !actor.permissions.has("finance.view")) throw forbidden();
  const r = await series(vendorDim(vendorId), ["listing_view", "store_view"], days);
  return { ...r, conversion: rate(r.totals.orders, r.totals.visitors) };
}

/** Marketplace funnel for the admin dashboard. */
export async function platformAnalytics(actor: Actor, days = 30) {
  requirePermission(actor, "admin.dashboard");
  const r = await series("", ["page_view"], days);
  const steps = await db.analyticsDaily.groupBy({
    by: ["metric"],
    where: { dimension: "", day: { gte: asDate(analyticsDay(new Date(Date.now() - (days - 1) * 86_400_000))) } },
    _sum: { count: true },
  });
  const sum = (m: Metric) => steps.find((s) => s.metric === m)?._sum.count ?? 0;
  return {
    ...r,
    funnel: { visitors: r.totals.visitors, listingViews: sum("listing_view"), searches: sum("search"), addToCart: sum("add_to_cart"), checkoutViews: sum("checkout_view"), orders: sum("order_placed") },
    conversion: rate(r.totals.orders, r.totals.visitors),
  };
}

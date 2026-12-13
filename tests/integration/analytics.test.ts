import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { analyticsDay, isBot, platformAnalytics, recordEvent, recordPageView, sweepAnalytics, vendorAnalytics } from "@/server/services/analytics";
import { addToCart } from "@/server/services/cart";
import { placeOrder } from "@/server/services/checkout";
import { checkoutPayload, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";

beforeEach(async () => {
  await resetDb();
});

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
const count = async (metric: string, dimension = "") =>
  (await db.analyticsDaily.findUnique({ where: { day_metric_dimension: { day: new Date(`${analyticsDay()}T00:00:00Z`), metric, dimension } } }))?.count ?? 0;

describe("cookieless analytics", () => {
  it("counts a visitor once per day however many pages they view, and attributes views to the seller", async () => {
    const { vendor } = await makeVendor();
    for (let i = 0; i < 3; i++) await recordPageView("listing_view", { ip: "203.0.113.5", ua: UA, vendorId: vendor.id });
    await recordPageView("page_view", { ip: "203.0.113.5", ua: UA });
    await recordPageView("store_view", { ip: "198.51.100.9", ua: UA, vendorId: vendor.id });

    expect(await count("visitors")).toBe(2);
    expect(await count("page_view")).toBe(5);
    expect(await count("listing_view")).toBe(3);
    expect(await count("visitors", `v:${vendor.id}`)).toBe(2);
    expect(await count("listing_view", `v:${vendor.id}`)).toBe(3);
  });

  it("stores no IP addresses or user agents, and forgets visitor codes once the day is over", async () => {
    await recordPageView("page_view", { ip: "203.0.113.5", ua: UA });
    const rows = await db.analyticsVisitor.findMany();
    expect(rows).toHaveLength(1);
    expect(JSON.stringify(rows)).not.toContain("203.0.113.5");
    expect(JSON.stringify(rows)).not.toContain("Chrome");

    // pretend it's tomorrow: yesterday's salt and codes go, the totals stay
    const yesterday = new Date(`${analyticsDay()}T00:00:00Z`);
    yesterday.setUTCDate(yesterday.getUTCDate() - 1);
    await db.analyticsVisitor.updateMany({ data: { day: yesterday } });
    await db.analyticsSalt.updateMany({ data: { day: yesterday } });
    expect(await sweepAnalytics()).toBeGreaterThan(0);
    expect(await db.analyticsVisitor.count()).toBe(0);
    expect(await db.analyticsSalt.count()).toBe(0);
    expect(await count("visitors")).toBe(1);
  });

  it("ignores bots and sellers viewing their own shop", async () => {
    const { vendor, actor: seller } = await makeVendor();
    expect(isBot("Googlebot/2.1 (+http://www.google.com/bot.html)")).toBe(true);
    expect(isBot("")).toBe(true);
    expect(await recordPageView("listing_view", { ip: "1.1.1.1", ua: "curl/8.4.0", vendorId: vendor.id })).toBe(false);
    await recordPageView("listing_view", { ip: "1.1.1.1", ua: UA, vendorId: vendor.id, viewerVendorIds: seller.vendorIds });
    expect(await count("listing_view", `v:${vendor.id}`)).toBe(0);
    expect(await count("listing_view")).toBe(1); // still a marketplace page view
  });

  it("feeds the seller's conversion rate and the admin funnel from real cart and order events", async () => {
    const { vendor, actor: seller } = await makeVendor();
    const { variant } = await makeListing(vendor.id, { stock: 5 });
    const buyer = await makeUser();
    await recordPageView("listing_view", { ip: "203.0.113.5", ua: UA, vendorId: vendor.id });
    await recordPageView("listing_view", { ip: "203.0.113.6", ua: UA, vendorId: vendor.id });
    await addToCart(buyer, variant.id, 1);
    await placeOrder(buyer, checkoutPayload());

    const v = await vendorAnalytics(seller, vendor.id, 30);
    expect(v.totals).toMatchObject({ visitors: 2, views: 2, carts: 1, orders: 1 });
    expect(v.conversion).toBe(50);
    expect(v.series).toHaveLength(30);
    expect(v.series.at(-1)).toMatchObject({ day: analyticsDay(), visitors: 2, orders: 1 });

    const admin = await makeUser(["admin"]);
    const p = await platformAnalytics(admin, 30);
    expect(p.funnel).toMatchObject({ visitors: 2, listingViews: 2, addToCart: 1, orders: 1 });

    await expect(vendorAnalytics(buyer, vendor.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(platformAnalytics(buyer)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("never fails the caller when recording an event fails", async () => {
    await db.$executeRawUnsafe(`ALTER TABLE analytics_daily RENAME TO analytics_daily_off`);
    try {
      await expect(recordEvent("add_to_cart", ["x"])).resolves.toBeUndefined();
    } finally {
      await db.$executeRawUnsafe(`ALTER TABLE analytics_daily_off RENAME TO analytics_daily`);
    }
  });
});

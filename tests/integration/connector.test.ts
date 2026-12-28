import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/server/db";
import { createConnectorKey, listConnectorKeys, revokeConnectorKey } from "@/server/services/connector";
import { fileReport } from "@/server/services/engagement";
import { CONNECTOR_SCOPE_KEYS } from "@/domain/connector";
import { addToCart } from "@/server/services/cart";
import { placeOrder } from "@/server/services/checkout";
import { openTicket } from "@/server/services/support";
import { checkoutPayload, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";
import type { Actor } from "@/server/auth/actor";

vi.mock("@/server/auth/session", () => ({ clientIp: async () => "203.0.113.9" }));
const { POST } = await import("@/app/api/mcp/route");

const V = "2026-07-28";
const meta = { "io.modelcontextprotocol/protocolVersion": V, "io.modelcontextprotocol/clientCapabilities": {} };
let admin: Actor, customer: Actor, ticket: string, readKey: string, writeKey: string;

const send = (token: string | null, body: unknown, headers: Record<string, string> = {}) =>
  POST(new NextRequest("https://shop.test/api/mcp", { method: "POST", headers: { host: "shop.test", "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) }));
const legacy = async (token: string, method: string, params: object = {}) => (await send(token, { jsonrpc: "2.0", id: 1, method, params })).json();
const modern = (token: string, method: string, params: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  send(token, { jsonrpc: "2.0", id: "a", method, params: { _meta: meta, ...params } }, { "mcp-protocol-version": V, "mcp-method": method, ...(params.name ? { "mcp-name": String(params.name) } : {}), ...headers });
const names = (r: { result: { tools: { name: string }[] } }) => r.result.tools.map((t) => t.name);

beforeAll(async () => {
  await resetDb();
  admin = await makeUser(["super_admin"], "Ada Admin");
  customer = await makeUser(["shopper"], "Ayesha Khan");
  ticket = (await openTicket(customer, "Parcel missing", "Order", "It has been a week and nothing came.")).id;
  readKey = (await createConnectorKey(admin, { name: "Read", scopes: ["support:read"], days: 30 })).token;
  writeKey = (await createConnectorKey(admin, { name: "Write", scopes: ["support:read", "support:write"], days: 30 })).token;
});

describe("keys", () => {
  it("only administrators manage them, and nothing stores or lists the key", async () => {
    for (const roles of [["shopper"], ["support"], ["moderator"]] as const) {
      const u = await makeUser([...roles]);
      await expect(createConnectorKey(u, { name: "Nope", scopes: ["support:read"], days: 30 })).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(listConnectorKeys(u)).rejects.toMatchObject({ code: "FORBIDDEN" });
      await expect(revokeConnectorKey(u, "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
    expect(JSON.stringify([await db.connectorKey.findMany(), await db.auditLog.findMany()])).not.toContain(readKey);
    expect(JSON.stringify(await listConnectorKeys(admin))).not.toContain("tokenHash");
  });

  it("rejects empty or unknown scopes and odd lifetimes", async () => {
    await expect(createConnectorKey(admin, { name: "Key", scopes: [], days: 30 })).rejects.toMatchObject({ code: "INVALID" });
    await expect(createConnectorKey(admin, { name: "Key", scopes: ["payouts:write"], days: 30 })).rejects.toMatchObject({ code: "INVALID" });
    await expect(createConnectorKey(admin, { name: "Key", scopes: ["toString"], days: 30 })).rejects.toMatchObject({ code: "INVALID" });
    await expect(createConnectorKey(admin, { name: "Key", scopes: ["support:read"], days: 99999 })).rejects.toMatchObject({ code: "INVALID" });
  });

  it("refuses missing, wrong, revoked and expired keys, and foreign origins", async () => {
    const ping = { jsonrpc: "2.0", id: 1, method: "ping" };
    const none = await send(null, ping);
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toContain("Bearer");
    expect((await send("vtk_" + "a".repeat(43), ping)).status).toBe(401);
    expect((await send(readKey, ping, { origin: "https://evil.test" })).status).toBe(403);

    const { token } = await createConnectorKey(admin, { name: "Temp", scopes: ["support:read"], days: 30 });
    expect((await send(token, ping)).status).toBe(200);
    const { id } = await db.connectorKey.findFirstOrThrow({ where: { name: "Temp" } });
    await db.connectorKey.update({ where: { id }, data: { expiresAt: new Date(0) } });
    expect((await send(token, ping)).status).toBe(401);
    await db.connectorKey.update({ where: { id }, data: { expiresAt: new Date(Date.now() + 1e6) } });
    await revokeConnectorKey(admin, id);
    expect((await send(token, ping)).status).toBe(401);
  });

  it("dies with its creator's access", async () => {
    const temp = await makeUser(["super_admin"]);
    const { token } = await createConnectorKey(temp, { name: "Leaver", scopes: ["support:read"], days: 30 });
    expect(names(await legacy(token, "tools/list"))).toHaveLength(2);
    await db.userRole.deleteMany({ where: { userId: temp.userId } });
    expect((await send(token, { jsonrpc: "2.0", id: 1, method: "ping" })).status).toBe(401);
  });
});

describe("protocol", () => {
  it("serves older clients through initialize", async () => {
    const r = await legacy(readKey, "initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } });
    expect(r.result).toMatchObject({ protocolVersion: "2025-06-18", capabilities: { tools: {} } });
    expect((await send(readKey, { jsonrpc: "2.0", method: "notifications/initialized" })).status).toBe(202);
    expect(names(await legacy(readKey, "tools/list"))).toEqual(["list_support_tickets", "get_support_ticket"]);
  });

  it("serves 2026-07-28 clients statelessly", async () => {
    expect((await (await modern(readKey, "server/discover")).json()).result).toMatchObject({ resultType: "complete", supportedVersions: expect.arrayContaining([V]) });
    expect((await (await modern(readKey, "tools/list")).json()).result).toMatchObject({ resultType: "complete", cacheScope: "private" });
    const missing = await modern(readKey, "resources/list");
    expect([missing.status, (await missing.json()).error.code]).toEqual([404, -32601]);
  });

  it("rejects mismatched headers, unknown versions and bad bodies", async () => {
    const code = async (p: Promise<Response>) => { const r = await p; return [r.status, (await r.json()).error.code]; };
    expect(await code(modern(readKey, "tools/list", {}, { "mcp-method": "tools/call" }))).toEqual([400, -32020]);
    expect(await code(modern(readKey, "tools/call", { name: "get_support_ticket" }, { "mcp-name": "other" }))).toEqual([400, -32020]);
    expect(await code(modern(readKey, "tools/list", { _meta: { ...meta, "io.modelcontextprotocol/protocolVersion": "1900-01-01" } }, { "mcp-protocol-version": "1900-01-01" }))).toEqual([400, -32022]);
    expect(await code(send(readKey, "{nope"))).toEqual([400, -32700]);
    expect(await code(send(readKey, []))).toEqual([400, -32600]);
    expect((await send(readKey, "x".repeat(70_000))).status).toBe(413);
  });
});

describe("tools", () => {
  const call = (token: string, name: string, args: object) => legacy(token, "tools/call", { name, arguments: args });

  it("a read key can read but not write, and sees no contact details", async () => {
    const r = await call(readKey, "get_support_ticket", { ticketId: ticket });
    expect(r.result.structuredContent).toMatchObject({ id: ticket, customer: "Ayesha" });
    expect(JSON.stringify(r)).not.toContain(customer.email);
    expect(JSON.stringify(r)).not.toContain("Khan");
    expect((await call(readKey, "reply_to_support_ticket", { ticketId: ticket, message: "hi there" })).error.code).toBe(-32602);
    expect(await db.supportMessage.count({ where: { ticketId: ticket, isAutomated: false } })).toBe(1);
  });

  it("a write key replies as its creator, with an audit trail", async () => {
    const r = await call(writeKey, "reply_to_support_ticket", { ticketId: ticket, message: "We're checking with the courier." });
    expect(r.result.structuredContent).toEqual({ sent: true, ticketId: ticket, status: "PENDING" });
    const log = await db.auditLog.findFirstOrThrow({ where: { action: "support.reply", entityId: ticket } });
    expect(log).toMatchObject({ actorId: admin.userId, after: expect.objectContaining({ via: "connector" }) });
    expect(await db.auditLog.count({ where: { action: "connector.call" } })).toBeGreaterThan(0);
  });

  it("returns readable errors for bad input and missing tickets", async () => {
    expect((await call(readKey, "get_support_ticket", { ticketId: ticket, extra: 1 })).result).toMatchObject({ isError: true });
    expect((await call(readKey, "get_support_ticket", { ticketId: "nope" })).result).toMatchObject({ isError: true, content: [{ text: "Ticket not found." }] });
  });

  it("an all-tools key can moderate, tells what it touched, and has no money, account or settings tool", async () => {
    const { token } = await createConnectorKey(admin, { name: "All", scopes: [...CONNECTOR_SCOPE_KEYS], days: 30 });
    const tools = names(await legacy(token, "tools/list"));
    expect(tools).toHaveLength(16);
    expect(tools.filter((n) => /refund|payout|commission|dispute|user|staff|role|setting|broadcast/.test(n))).toEqual([]);

    const v = await makeVendor();
    const { listing } = await makeListing(v.vendor.id, { price: "1000", stock: 1 });
    const sold = await makeListing(v.vendor.id, { price: "1000", stock: 1 });
    await addToCart(customer, sold.variant.id, 1);
    const { orderId } = await placeOrder(customer, checkoutPayload());
    const item = await db.orderItem.findFirstOrThrow({ where: { vendorOrder: { orderId } } });
    await db.listing.update({ where: { id: listing.id }, data: { status: "PENDING_REVIEW" } });
    await fileReport(customer, { targetType: "LISTING", targetId: listing.id, reason: "Fake" });
    const report = await db.report.findFirstOrThrow({ where: { targetId: listing.id } });
    const review = await db.review.create({ data: { authorId: customer.userId, orderItemId: item.id, listingId: sold.listing.id, vendorId: v.vendor.id, target: "PRODUCT", rating: 1, body: "Rude words", status: "FLAGGED" } });

    for (const [n, a] of [
      ["get_marketplace_overview", {}], ["find_orders", { number: "VT" }], ["list_listings_to_review", {}], ["get_listing", { listingId: listing.id }],
      ["list_stores", { status: "APPROVED" }], ["list_reports", {}], ["list_reviews", {}], ["list_support_tickets", {}],
      ["moderate_listing", { listingId: listing.id, decision: "APPROVE" }], ["close_report", { reportId: report.id, outcome: "DISMISSED" }], ["moderate_review", { reviewId: review.id, action: "HIDE", reason: "Abusive" }],
      ["set_store_status", { storeId: v.vendor.id, status: "SUSPENDED", reason: "Selling fakes" }],
      ["update_support_ticket", { ticketId: ticket, priority: "HIGH" }], ["add_support_note", { ticketId: ticket, note: "Checked." }],
    ] as const) {
      const r = (await call(token, n, a)).result;
      expect(r, n).toMatchObject({ isError: false });
      expect(JSON.stringify(r), n).not.toMatch(/@|Khan/); // no email addresses or surnames
    }
    expect((await db.vendor.findUniqueOrThrow({ where: { id: v.vendor.id } })).status).toBe("SUSPENDED");
    expect((await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).status).toBe("PAUSED"); // approved, then taken offline with its store
    expect((await db.review.findUniqueOrThrow({ where: { id: review.id } })).status).toBe("HIDDEN");
    expect((await db.report.findUniqueOrThrow({ where: { id: report.id } })).status).toBe("DISMISSED");
    expect((await db.auditLog.findMany({ where: { action: "connector.call" } })).map((l) => (l.after as { target?: string }).target)).toEqual(expect.arrayContaining([listing.id, report.id, review.id, v.vendor.id]));

    for (const [n, a] of [["moderate_listing", { listingId: listing.id, decision: "REJECT" }], ["set_store_status", { storeId: v.vendor.id, status: "REJECTED" }], ["close_report", { reportId: report.id, outcome: "RESOLVED" }], ["moderate_review", { reviewId: "nope", action: "HIDE", reason: "Abusive" }]] as const)
      expect((await call(token, n, a)).result, n).toMatchObject({ isError: true });
  });

  it("a look-only key has none of the tools that change things", async () => {
    const { token } = await createConnectorKey(admin, { name: "Look", scopes: CONNECTOR_SCOPE_KEYS.filter((k) => k.endsWith(":read")), days: 30 });
    expect(names(await legacy(token, "tools/list")).filter((n) => !/^(get|list|find)_/.test(n))).toEqual([]);
    expect((await call(token, "moderate_listing", { listingId: "x", decision: "APPROVE" })).error.code).toBe(-32602);
  });
});

import { beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { db } from "@/server/db";
import { addTicketNote, getStaffTicket, openTicket, replyAsStaff, ticketQueue, ticketStats, updateTicket } from "@/server/services/support";
import { authenticateConnector, callConnectorTool, createConnectorKey } from "@/server/services/connector";
import { maybeSupportAiFirstAnswer } from "@/server/services/assistant";
import { makeUser, resetDb } from "../support/factories";
import type { Actor } from "@/server/auth/actor";

vi.mock("@/server/auth/session", () => ({ clientIp: async () => "203.0.113.9" }));
const { POST, DELETE } = await import("@/app/api/support/enquiries/route");

const CNC = "cnc-".padEnd(43, "a");
const THRIFT = "thrift-".padEnd(43, "b");
const good = { reference: "VCN-261226-ABCDEFGH", name: "Bilal Ahmed", email: "bilal@example.com", phone: "+92 300 1234567", subject: "Quotation request: 3D Relief Carving", message: "Material: MDF\n\nLion panel please" };
let agent: Actor, admin: Actor;

const req = (method: string, key: string | null, body: unknown) =>
  new NextRequest("https://shop.test/api/support/enquiries", { method, headers: { "content-type": "application/json", ...(key ? { authorization: `Bearer ${key}` } : {}) }, body: typeof body === "string" ? body : JSON.stringify(body) });
const send = (key: string | null, body: unknown) => POST(req("POST", key, body));
const remove = (key: string | null, reference: string) => DELETE(req("DELETE", key, { reference }));
const find = (source: string, externalRef: string) => db.supportTicket.findUnique({ where: { source_externalRef: { source, externalRef } }, include: { messages: true } });

beforeAll(async () => {
  await resetDb();
  process.env.ENQUIRY_KEY_CNC = CNC;
  process.env.ENQUIRY_KEY_THRIFT = THRIFT;
  agent = await makeUser(["support"], "Sam Agent");
  admin = await makeUser(["super_admin"], "Ada Admin");
});

describe("receiving", () => {
  it("refuses missing, wrong, short and unset keys", async () => {
    for (const k of [null, "x".repeat(43), CNC.slice(0, -1), `${CNC}a`]) expect((await send(k, good)).status).toBe(401);
    process.env.ENQUIRY_KEY_CNC = "short";
    expect((await send("short", good)).status).toBe(401);
    delete process.env.ENQUIRY_KEY_CNC;
    expect((await send(CNC, good)).status).toBe(401);
    expect((await send("undefined".padEnd(43, "x"), good)).status).toBe(401);
    process.env.ENQUIRY_KEY_CNC = CNC;
    expect(await db.supportTicket.count()).toBe(0);
  });

  it("stores an enquiry once, however often or at once it is sent", async () => {
    const statuses = (await Promise.all([send(CNC, good), send(CNC, good), send(CNC, good)])).map((r) => r.status).sort();
    expect(statuses).toEqual([200, 200, 201]);
    expect((await send(CNC, good)).status).toBe(200);
    const t = (await find("CNC", good.reference))!;
    expect(t).toMatchObject({ userId: null, contactName: good.name, contactEmail: good.email, contactPhone: good.phone, status: "OPEN", category: "Enquiry" });
    expect(t.messages.map((m) => [m.body, m.authorId, m.isStaff])).toEqual([[good.message, null, false]]);
    expect(t.waitingSince).not.toBeNull();
  });

  it("tells staff in the app without customer details, and emails nobody", async () => {
    const n = await db.notification.findMany();
    expect(n.map((x) => x.userId).sort()).toEqual([agent.userId, admin.userId].sort());
    expect(JSON.stringify([n, await db.auditLog.findMany()])).not.toMatch(/Bilal|bilal@|1234567/);
    expect(await db.outboundMessage.count()).toBe(0);
  });

  it("rejects bad input with a reason", async () => {
    const bad = [
      "not json", [], { ...good, reference: "a b" }, { ...good, name: "  " }, { ...good, email: "nope" }, { ...good, phone: "call me" },
      { ...good, email: undefined, phone: undefined }, { ...good, message: "x".repeat(10_001) }, { ...good, userId: agent.userId }, { ...good, source: "THRIFT" },
    ];
    for (const b of bad) {
      const r = await send(CNC, b);
      expect(r.status, JSON.stringify(b).slice(0, 80)).toBe(422);
      expect((await r.json()).error).toBeTruthy();
    }
    expect((await send(CNC, { ...good, message: "x".repeat(70_000) })).status).toBe(413);
  });
});

describe("staff side", () => {
  it("shows, finds, filters and works on an enquiry without contacting the customer", async () => {
    await openTicket(await makeUser(["shopper"], "Ayesha Khan"), "Parcel missing", "Order", "It has been a week and nothing came.");
    const t = (await find("CNC", good.reference))!;
    for (const q of ["bilal", "BILAL@", "1234567", "ABCDEFGH"]) expect((await ticketQueue(agent, { q })).rows.map((r) => r.id), q).toEqual([t.id]);
    expect((await ticketQueue(agent, { source: "CNC" })).rows.map((r) => r.id)).toEqual([t.id]);
    expect((await ticketQueue(agent, { source: "VINTOLOGY" })).rows.map((r) => r.user?.name)).toEqual(["Ayesha Khan"]);
    expect((await ticketQueue(agent)).total).toBe(2);
    expect((await ticketStats(agent)).needsReply).toBe(2);
    expect((await ticketStats(agent, { customersOnly: true })).needsReply).toBe(1);

    const before = [await db.outboundMessage.count(), await db.notification.count()];
    await replyAsStaff(agent, t.id, "Sent a quotation by WhatsApp.");
    await addTicketNote(agent, t.id, "Prefers walnut");
    await updateTicket(agent, t.id, { status: "RESOLVED" });
    expect([await db.outboundMessage.count(), await db.notification.count()]).toEqual(before);
    expect(await getStaffTicket(agent, t.id)).toMatchObject({ status: "RESOLVED", assigneeId: agent.userId, isOwn: false, user: null });
  });

  it("needs the support permission", async () => {
    const t = (await find("CNC", good.reference))!;
    await expect(getStaffTicket(await makeUser(), t.id)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("gets no automated AI answer", async () => {
    const runner = vi.fn();
    await send(CNC, { ...good, reference: "VCN-AI-1" });
    await maybeSupportAiFirstAnswer((await find("CNC", "VCN-AI-1"))!.id, runner);
    expect(runner).not.toHaveBeenCalled();
  });
});

it("the admin connector can't see or touch outside enquiries", async () => {
  await send(CNC, { ...good, reference: "VCN-HIDDEN-1" });
  const t = (await find("CNC", "VCN-HIDDEN-1"))!;
  const { token } = await createConnectorKey(admin, { name: "Muse", scopes: ["support:read", "support:write"], days: 30 });
  const s = await authenticateConnector(`Bearer ${token}`, "203.0.113.9");
  const list = await callConnectorTool(s, "list_support_tickets", {});
  expect(JSON.stringify(list)).toContain("Parcel missing");
  expect(JSON.stringify(list)).not.toMatch(/Bilal|Quotation/);
  expect(list).toMatchObject({ ok: true, data: { totals: { needsReply: 1 } } });
  for (const [tool, args] of [["get_support_ticket", {}], ["reply_to_support_ticket", { message: "Hello" }], ["update_support_ticket", { status: "CLOSED" }], ["add_support_note", { note: "Hello" }]] as const)
    expect(await callConnectorTool(s, tool, { ticketId: t.id, ...args }), tool).toMatchObject({ ok: false });
  expect(await find("CNC", "VCN-HIDDEN-1")).toMatchObject({ status: "OPEN", messages: [{ isStaff: false }] });
});

describe("deleting", () => {
  it("one website can't delete or overwrite another's enquiry", async () => {
    expect(await (await remove(THRIFT, good.reference)).json()).toEqual({ deleted: false });
    expect(await find("CNC", good.reference)).not.toBeNull();
    expect((await send(THRIFT, { ...good, name: "Someone Else" })).status).toBe(201); // same reference, separate ticket
    expect((await find("CNC", good.reference))!.contactName).toBe(good.name);
  });

  it("removes the ticket, its messages and notes, and is safe to repeat", async () => {
    const id = (await find("CNC", good.reference))!.id;
    expect((await remove(null, good.reference)).status).toBe(401);
    expect(await (await remove(CNC, good.reference)).json()).toEqual({ deleted: true });
    expect(await (await remove(CNC, good.reference)).json()).toEqual({ deleted: false });
    expect([await db.supportTicket.count({ where: { id } }), await db.supportMessage.count({ where: { ticketId: id } }), await db.supportNote.count({ where: { ticketId: id } })]).toEqual([0, 0, 0]);
  });
});

it("the database refuses a ticket that belongs to nobody", async () => {
  await expect(db.supportTicket.create({ data: { subject: "Orphan", category: "Other" } })).rejects.toThrow();
});

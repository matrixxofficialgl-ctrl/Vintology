import { beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { addTicketNote, getMyTicket, getStaffTicket, listMyTickets, openTicket, replyAsCustomer, replyAsStaff, resolveMyTicket, supportAgents, ticketQueue, ticketStats, updateTicket } from "@/server/services/support";
import { isOverdue } from "@/domain/support";
import { makeUser, resetDb } from "../support/factories";
import type { Actor } from "@/server/auth/actor";

const BODY = "My parcel has not arrived and the tracking stopped.";
let customer: Actor, other: Actor, agent: Actor, agent2: Actor;

beforeAll(async () => {
  await resetDb();
  [customer, other, agent, agent2] = [await makeUser(["shopper"], "Ayesha Khan"), await makeUser(), await makeUser(["support"], "Sam Agent"), await makeUser(["support"], "Kim Agent")];
});
const row = (id: string) => db.supportTicket.findUniqueOrThrow({ where: { id } });

describe("customer side", () => {
  it("validates topic, subject, body and order ownership", async () => {
    await expect(openTicket(customer, "Parcel late", "Hacking", BODY)).rejects.toMatchObject({ code: "INVALID" });
    await expect(openTicket(customer, "Hi", "Order", BODY)).rejects.toMatchObject({ code: "INVALID" });
    await expect(openTicket(customer, "Parcel late", "Order", "short")).rejects.toMatchObject({ code: "INVALID" });
    await expect(openTicket(customer, "Parcel late", "Order", BODY, "someone-elses-order")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("never shows or lets another customer touch a ticket", async () => {
    const t = await openTicket(customer, "Private matter", "Account", BODY);
    await expect(getMyTicket(other, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(replyAsCustomer(other, t.id, "hello")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(resolveMyTicket(other, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    // staff permission doesn't open other people's tickets on the customer side either
    await expect(getMyTicket(agent, t.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect((await listMyTickets(other)).total).toBe(0);
  });

  it("staff notes never reach the customer", async () => {
    const t = await openTicket(customer, "Notes check", "Other", BODY);
    await addTicketNote(agent, t.id, "SECRET-NOTE: check for abuse");
    expect(JSON.stringify(await getMyTicket(customer, t.id))).not.toContain("SECRET-NOTE");
    expect(JSON.stringify(await listMyTickets(customer))).not.toContain("SECRET-NOTE");
    expect((await getStaffTicket(agent, t.id)).notes).toHaveLength(1);
  });

  it("closed is final; a reply reopens a resolved ticket", async () => {
    const t = await openTicket(customer, "Reopen me", "Order", BODY);
    await resolveMyTicket(customer, t.id);
    expect(await row(t.id)).toMatchObject({ status: "RESOLVED", waitingSince: null });
    await replyAsCustomer(customer, t.id, "It happened again.");
    expect(await row(t.id)).toMatchObject({ status: "OPEN", resolvedAt: null });
    await updateTicket(agent, t.id, { status: "CLOSED" });
    await expect(replyAsCustomer(customer, t.id, "Hello?")).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(replyAsStaff(agent, t.id, "Hello?")).rejects.toMatchObject({ code: "CONFLICT" });
  });
});

describe("staff side", () => {
  it("needs support.handle everywhere", async () => {
    const t = await openTicket(customer, "Permission check", "Order", BODY);
    for (const call of [() => ticketQueue(customer), () => ticketStats(customer), () => getStaffTicket(customer, t.id), () => supportAgents(customer), () => replyAsStaff(customer, t.id, "x"), () => addTicketNote(customer, t.id, "x"), () => updateTicket(customer, t.id, { status: "CLOSED" })])
      await expect(call()).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("a reply answers, assigns, stops the clock, emails the customer and is audited", async () => {
    const t = await openTicket(customer, "Answer me", "Order", BODY);
    expect((await row(t.id)).waitingSince).not.toBeNull();
    const emails = await db.outboundMessage.count({ where: { to: customer.email } });
    await replyAsStaff(agent, t.id, "We're on it.");
    const first = await row(t.id);
    expect(first).toMatchObject({ status: "PENDING", assigneeId: agent.userId, waitingSince: null });
    expect(first.firstResponseAt).not.toBeNull();
    expect(await db.outboundMessage.count({ where: { to: customer.email } })).toBe(emails + 1);
    expect(await db.auditLog.count({ where: { action: "support.reply", entityId: t.id } })).toBe(1);
    // a second agent helping doesn't take it over or move the first-response time
    await replyAsStaff(agent2, t.id, "Adding to that.", { resolve: true });
    expect(await row(t.id)).toMatchObject({ status: "RESOLVED", assigneeId: agent.userId, firstResponseAt: first.firstResponseAt });
  });

  it("can't work on their own ticket", async () => {
    const t = await openTicket(agent, "My own problem", "Account", BODY);
    await expect(replyAsStaff(agent, t.id, "x")).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateTicket(agent, t.id, { priority: "URGENT" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateTicket(agent2, t.id, { assigneeId: agent.userId })).rejects.toMatchObject({ code: "INVALID" });
  });

  it("assigns only to support staff and rejects unknown values", async () => {
    const t = await openTicket(customer, "Assign me", "Order", BODY);
    await expect(updateTicket(agent, t.id, { assigneeId: other.userId })).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateTicket(agent, t.id, { status: "DELETED" })).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateTicket(agent, t.id, { priority: "MAX" })).rejects.toMatchObject({ code: "INVALID" });
    await updateTicket(agent, t.id, { assigneeId: agent2.userId, priority: "URGENT" });
    expect(await db.notification.count({ where: { userId: agent2.userId, title: "Support ticket assigned to you" } })).toBe(1);
    expect((await ticketQueue(agent2, { assignee: "me", priority: "URGENT" })).rows.map((r) => r.id)).toEqual([t.id]);
  });

  it("keeps the original waiting time, lists the longest wait first, and searches", async () => {
    const old = await openTicket(customer, "Oldest zebra ticket", "Order", BODY);
    const since = new Date(Date.now() - 20 * 86_400_000);
    await db.supportTicket.update({ where: { id: old.id }, data: { waitingSince: since } });
    await replyAsCustomer(customer, old.id, "Still waiting!");
    expect((await row(old.id)).waitingSince).toEqual(since);
    const q = await ticketQueue(agent);
    expect(q.rows[0].id).toBe(old.id);
    expect(isOverdue(q.rows[0])).toBe(true);
    expect((await ticketQueue(agent, { q: "ZEBRA" })).total).toBe(1);
    expect((await ticketQueue(agent, { q: ["a", "b"] as unknown as string, page: NaN })).page).toBe(1);
    expect((await ticketStats(agent)).waitedOverADay).toBe(1);
  });
});

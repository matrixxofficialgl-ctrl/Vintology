import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { db } from "@/server/db";
import type { Actor } from "@/server/auth/actor";
import type { ModelRunner } from "@/server/services/assistant";
import { AssistantUnavailable } from "@/server/services/assistant";
import { answerChat, chatJobs, chatOverview, chatState, endChat, rateChat, readFile, requestHuman, sendFile, sendMessage, startChat, summarise, type Visitor } from "@/server/services/live-chat";
import { agentReply, agentState, chatDetail, chatList, chatNumbers, chatReport, escalateChat, labelChat, presence, resumeAi, saveChatSetting, setChatStatus, takeOver, transferChat } from "@/server/services/live-chat-staff";
import { callMuseTool, createMuseKey, museOverview, museTools, reviewDraft, reviewProposal, revokeMuseKey } from "@/server/services/muse-support";
import { authenticateConnector, callConnectorTool, createConnectorKey, listConnectorKeys, type ConnectorSession } from "@/server/services/connector";
import { addTicketNote, getMyTicket, listMyTickets, replyAsStaff, updateTicket } from "@/server/services/support";
import { emailSettings } from "@/server/services/email-support";
import { MUSE_SCOPE_KEYS } from "@/domain/connector";
import { CHAT_SAY } from "@/domain/live-chat";
import { store } from "@/server/rate-limit";
import { makeListing, makeUser, makeVendor, resetDb } from "../support/factories";

/** The scenarios of task 044, part 14. Artificial people, a stand-in for the AI, no outside service. */

let owner: Actor, admin: Actor, agent: Actor, second: Actor, buyer: Actor, other: Actor;
let n = 0;
const cid = () => `client-${++n}-abcdef`;
const as = (actor: Actor | null, token: string | null = null): Visitor => ({ actor, token });
const model = (o: object | string = {}): ModelRunner => async () => (async function* () {
  yield typeof o === "string" ? o : JSON.stringify({ reply: "You can browse every category at https://vintology.shop/categories.", needsHuman: false, confidence: 0.9, topic: "BUYING", priority: "NORMAL", ...o });
})();
const never: ModelRunner = async () => { throw new Error("the AI must not be asked"); };
const start = (v: Visitor, body = "How do I find a leather jacket?", extra = {}) => startChat(v, { body, clientId: cid(), ...extra }, "203.0.113.7");
const load = (id: string) => db.supportTicket.findUniqueOrThrow({ where: { id }, include: { liveChat: true, messages: { orderBy: { createdAt: "asc" }, include: { attachment: true } } } });
const lines = async (id: string) => (await load(id)).messages.filter((m) => !m.kind).map((m) => `${m.isStaff ? (m.isAutomated ? "ai" : "agent") : "customer"}: ${m.body}`);
const online = (...actors: Actor[]) => Promise.all(actors.map((a) => presence(a, true)));
/** A buyer's chat that an agent has taken over. */
const withAgent = async (v: Visitor = as(buyer), who = agent) => {
  const { id } = await start(v, "I want to talk to a person please");
  await answerChat(v, id, null, never);
  await takeOver(who, id);
  return id;
};
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(40)]);

beforeAll(async () => {
  await resetDb();
  owner = await makeUser(["super_admin"], "Omar Owner");
  admin = await makeUser(["admin"], "Adeel Admin");
  agent = await makeUser(["support"], "Sana Support");
  second = await makeUser(["support"], "Bilal Backup");
  buyer = await makeUser(["shopper"], "Ayesha Khan");
  other = await makeUser(["shopper"], "Someone Else");
});
beforeEach(async () => {
  await db.supportTicket.deleteMany({});
  await db.supportPresence.deleteMany({});
  await db.notification.deleteMany({});
  await db.outboundMessage.deleteMany({});
  (store as unknown as { buckets?: Map<string, unknown> }).buckets?.clear();
  await db.platformSetting.deleteMany({ where: { key: { in: ["muse.suspended", "chat.museTemplates", "email.facts", "ai.enabled"] } } });
  await saveChatSetting(owner, "enabled", true);
});

describe("customers", () => {
  it("1. a guest starts a chat without an account", async () => {
    const r = await start(as(null), "Do you deliver to Quetta?", { name: "Guest One", email: "Guest@Example.com" });
    expect(r.token).toMatch(/^[\w-]{40,}$/);
    const t = await load(r.id);
    expect(t).toMatchObject({ source: "CHAT", userId: null, contactName: "Guest One", contactEmail: "guest@example.com", status: "OPEN" });
    expect(t.liveChat!.reference).toMatch(/^VC-[2-9A-Z]{6}$/);
    expect(JSON.stringify(t)).not.toContain(r.token!); // only the hash is stored
    const s = await chatState(as(null, r.token), r.id);
    expect(s).toMatchObject({ mode: "AI", aiDue: true, status: "OPEN" });
    expect(s.messages).toMatchObject([{ from: "me", body: "Do you deliver to Quetta?" }]);
  });

  it("is off until a Super Admin switches it on", async () => {
    await expect(saveChatSetting(admin, "enabled", false)).rejects.toThrow("Only a Super Admin");
    await saveChatSetting(owner, "enabled", false);
    await expect(start(as(buyer))).rejects.toThrow("isn't available");
    expect((await chatOverview(as(null))).enabled).toBe(false);
  });

  it("2. a buyer's chat belongs to the account and one open chat is continued", async () => {
    const [a, b] = await Promise.all([start(as(buyer), "First"), start(as(buyer), "Second")]);
    expect(a.id).toBe(b.id);
    expect(a.token).toBeNull();
    expect((await load(a.id)).userId).toBe(buyer.userId);
    expect((await chatOverview(as(buyer))).chats).toHaveLength(1);
    // The ticket pages leave chats alone.
    expect((await listMyTickets(buyer)).rows).toHaveLength(0);
    await expect(getMyTicket(buyer, a.id)).rejects.toThrow("not found");
  });

  it("3. a seller's chat uses the seller's own facts, without balances or staff queues", async () => {
    const { actor } = await makeVendor({ name: "Quiet Corner" });
    const { id } = await start(as(actor), "Is my store open for business?");
    let prompt = "";
    await answerChat(as(actor), id, "/seller", async (m, messages, o) => {
      prompt = messages[0]!.content;
      return model()(m, messages, o);
    });
    expect(prompt).toContain("Quiet Corner");
    expect(prompt).toContain("CURRENT_PAGE: /seller");
    expect(prompt).not.toMatch(/Balance|staffQueues/);
  });

  it("4. the AI answers a simple question once, and that alone doesn't count as resolved", async () => {
    const { id } = await start(as(buyer));
    await Promise.all([answerChat(as(buyer), id, null, model()), answerChat(as(buyer), id, null, model())]);
    expect(await lines(id)).toEqual(["customer: How do I find a leather jacket?", "ai: You can browse every category at https://vintology.shop/categories."]);
    const t = await load(id);
    expect(t).toMatchObject({ status: "PENDING", waitingSince: null, firstResponseAt: null });
    expect(t.liveChat!.topic).toBe("BUYING");
    expect(await chatNumbers(7)).toMatchObject({ total: 1, aiResolved: 0, humanResolved: 0 });
    await endChat(as(buyer), id, true);
    expect((await load(id)).liveChat!.resolvedBy).toBe("AI");
    expect(await chatNumbers(7)).toMatchObject({ aiResolved: 1, humanResolved: 0 });
    await expect(rateChat(as(buyer), id, 6)).rejects.toThrow();
    await rateChat(as(buyer), id, 5);
    expect(await chatNumbers(7)).toMatchObject({ rating: 5, ratings: 1 });
  });

  it("quotes a price from a live listing, and nothing else with a number", async () => {
    const { vendor } = await makeVendor();
    await makeListing(vendor.id, { price: "12000.00" });
    const { id } = await start(as(buyer), "Do you have a leather jacket?");
    await answerChat(as(buyer), id, null, model({ reply: "Yes, there is a Vintage Leather Jacket for Rs 12,000." }));
    expect((await lines(id)).at(-1)).toContain("12,000");
    await sendMessage(as(buyer), id, { body: "And a leather bag?", clientId: cid() });
    await answerChat(as(buyer), id, null, model({ reply: "Yes, a leather bag costs Rs 4,500." }));
    expect((await lines(id)).at(-1)).toBe(`ai: ${CHAT_SAY.unsure.EN}`);
    expect((await chatState(as(buyer), id)).offerHuman).toBe(true);
  });

  it.each([
    ["not confident", { confidence: 0.3 }],
    ["asks for a person itself", { needsHuman: true }],
    ["promises a refund", { reply: "You will get your refund soon." }],
    ["promises approval", { reply: "Your store has been approved." }],
    ["links elsewhere", { reply: "Please look at https://example.com for this." }],
    ["asks for a code", { reply: "Please send me your OTP code so I can check." }],
  ])("doesn't pass on an answer that is or %s", async (_name, o) => {
    const { id } = await start(as(buyer));
    await answerChat(as(buyer), id, null, model(o));
    expect((await lines(id)).at(-1)).toBe(`ai: ${CHAT_SAY.unsure.EN}`);
    await sendMessage(as(buyer), id, { body: "Then what else could I try?", clientId: cid() });
    await answerChat(as(buyer), id, null, model(o)); // twice in a row: a person
    expect((await load(id)).liveChat!.mode).toBe("WAITING");
  });

  it.each([["unusable output", model("no idea")], ["no provider", (async () => { throw new AssistantUnavailable("off"); }) as ModelRunner]])("hands over when the AI has %s", async (_n, runner) => {
    const { id } = await start(as(buyer));
    expect(await answerChat(as(buyer), id, null, runner)).toEqual({ handedOver: true });
    expect((await load(id)).liveChat!.mode).toBe("WAITING");
  });

  it("answers in Roman Urdu", async () => {
    const { id } = await start(as(null), "Mujhe apni dukaan kholni hai, kya karna hoga?");
    const t = await load(id);
    expect(t.liveChat!.language).toBe("ROMAN_UR");
  });

  it("never stores card numbers, CNIC numbers or passwords", async () => {
    const r = await start(as(buyer), "My card 4111 1111 1111 1111, CNIC 35202-1234567-1, password is hunter22");
    expect(r.masked).toBe(true);
    const [m] = await lines(r.id);
    expect(m).not.toMatch(/4111|35202|hunter/);
  });
});

describe("a person takes over", () => {
  it("5. asking for a person: the online agent with the fewest chats gets it, with a summary", async () => {
    await online(agent, second);
    await withAgent(as(other), agent);
    const { id } = await start(as(buyer), "Can I speak to a real person?");
    expect(await answerChat(as(buyer), id, null, never)).toEqual({ handedOver: true });
    const t = await load(id);
    expect(t.assigneeId).toBe(second.userId);
    expect(t.liveChat).toMatchObject({ mode: "WAITING", handoverReason: "Asked for a person" });
    expect(t.liveChat!.aiSummary).toContain("Can I speak to a real person?");
    expect(await db.notification.count({ where: { userId: second.userId, link: `/admin/chat/${id}` } })).toBe(1);
    expect(await chatState(as(buyer), id)).toMatchObject({ online: true, ahead: 0, aiDue: false });
    await summarise(id, model("The customer wants to talk to a person. Nothing was answered yet."));
    expect((await load(id)).liveChat!.aiSummary).toContain("Nothing was answered yet");
  });

  it("says so when nobody is online, emails the team and lets the AI help with general questions", async () => {
    const { id } = await start(as(buyer), "I need a human");
    await answerChat(as(buyer), id, null, never);
    expect((await lines(id)).at(-1)).toBe(`ai: ${CHAT_SAY.handoverOffline.EN}`);
    expect(await chatState(as(buyer), id)).toMatchObject({ online: false, ahead: null });
    expect(await db.outboundMessage.count()).toBeGreaterThan(0);
    await sendMessage(as(buyer), id, { body: "Meanwhile, where are the categories?", clientId: cid() });
    await answerChat(as(buyer), id, null, model());
    const t = await load(id);
    expect(t.messages.at(-1)!.body).toContain("/categories");
    expect(t).toMatchObject({ status: "OPEN" }); // still waiting for a person
    expect(t.liveChat!.mode).toBe("WAITING");
    await requestHuman(as(buyer), id); // again: nothing new
    expect(await db.liveChatEvent.count({ where: { ticketId: id, type: "HANDOVER" } })).toBe(1);
  });

  it("6. an agent takes over, answers in real time and the AI is silent", async () => {
    await online(agent);
    const id = await withAgent();
    const s = await chatState(as(buyer), id);
    expect(s).toMatchObject({ mode: "HUMAN", agent: "Sana" });
    expect(s.messages.some((m) => m.from === "event" && m.body === "Sana from Vintology Support joined the chat")).toBe(true);
    await sendMessage(as(buyer), id, { body: "Where are the categories?", clientId: cid() });
    await answerChat(as(buyer), id, null, never);
    const key = cid();
    await agentReply(agent, id, "Hello, open the menu and choose Categories.", key);
    await agentReply(agent, id, "Hello, open the menu and choose Categories.", key); // sent twice by a bad connection
    expect((await chatState(as(buyer), id)).messages.filter((m) => m.from === "agent")).toMatchObject([{ name: "Sana" }]);
    const t = await load(id);
    expect(t).toMatchObject({ status: "PENDING", assigneeId: agent.userId });
    expect(t.firstResponseAt).not.toBeNull();
    await expect(agentReply(second, id, "Me too")).rejects.toThrow("Take over");
    await expect(takeOver(second, id)).rejects.toThrow("transfer");
    await expect(agentReply(agent, id, "Please send me your card number")).rejects.toThrow("Never ask");
    await agentReply(agent, id, "Please don't send your password here.");
    // The general ticket tools stay out of it.
    await expect(replyAsStaff(agent, id, "Hello")).rejects.toThrow("Live chat");
    await expect(updateTicket(agent, id, { status: "CLOSED" })).rejects.toThrow("Live chat");
  });

  it("7. a chat is transferred with a note", async () => {
    const id = await withAgent();
    await agentReply(agent, id, "I'm asking a colleague.");
    await expect(transferChat(second, id, second.userId)).rejects.toThrow("Only the agent");
    await expect(transferChat(agent, id, buyer.userId)).rejects.toThrow();
    await transferChat(agent, id, second.userId, "Knows about stores");
    expect(await load(id)).toMatchObject({ assigneeId: second.userId, status: "OPEN" });
    await answerChat(as(buyer), id, null, never); // nobody online, but a person was in this chat: the AI stays out
    await takeOver(second, id);
    await agentReply(second, id, "Hello, Bilal here.");
    const d = await chatDetail(second, id);
    expect(d.events.filter((e) => e.type === "TRANSFERRED")).toMatchObject([{ actor: "Sana Support", target: "Bilal Backup", detail: "Knows about stores" }]);
    expect((await chatState(as(buyer), id)).agent).toBe("Bilal");
  });

  it("8. the AI only comes back when the agent says so", async () => {
    const id = await withAgent();
    await expect(resumeAi(agent, id)).rejects.toThrow("Answer the customer");
    await agentReply(agent, id, "That's settled. The assistant can help with the rest.");
    await expect(resumeAi(second, id)).rejects.toThrow("Only the agent");
    await resumeAi(agent, id);
    await sendMessage(as(buyer), id, { body: "Where are the categories?", clientId: cid() });
    expect((await chatState(as(buyer), id)).aiDue).toBe(true);
    await answerChat(as(buyer), id, null, model());
    expect((await lines(id)).at(-1)).toContain("ai: You can browse");
    expect(await load(id)).toMatchObject({ assigneeId: null });
  });

  it.each([
    ["I want a refund for my order", "RETURNS"], ["My payment failed but the money is gone", "PAYMENT"], ["My parcel never arrived", "ORDER_DELIVERY"], ["Why was my listing rejected?", "LISTINGS"],
    ["This seller is a scammer, he cheated me", "SAFETY"], ["My lawyer will contact you", "PRIVACY_LEGAL"], ["I can't log in to my account", "ACCOUNT"], ["mujhe paisay wapis chahiye", "RETURNS"],
  ])("12. always a person: %s", async (body, topic) => {
    const { id } = await start(as(buyer), body);
    await answerChat(as(buyer), id, null, never);
    expect((await load(id)).liveChat).toMatchObject({ mode: "WAITING", topic });
  });

  it("rules look at every unanswered message, not only the last", async () => {
    const { id } = await start(as(buyer), "I want a refund");
    await sendMessage(as(buyer), id, { body: "hello?", clientId: cid() });
    await answerChat(as(buyer), id, null, never);
    expect((await load(id)).liveChat!.mode).toBe("WAITING");
  });

  it("drops an answer that arrives after an agent joined or the customer wrote again", async () => {
    const { id } = await start(as(buyer));
    await answerChat(as(buyer), id, null, async (...a) => { await takeOver(agent, id); return model()(...a); });
    expect((await lines(id)).filter((l) => l.startsWith("ai"))).toEqual([]);
    const b = await start(as(other));
    await answerChat(as(other), b.id, null, async (...a) => { await sendMessage(as(other), b.id, { body: "One more thing", clientId: cid() }); return model()(...a); });
    expect((await lines(b.id)).filter((l) => l.startsWith("ai"))).toEqual([]);
    expect((await chatState(as(other), b.id)).aiDue).toBe(true);
  });

  it("notes, resolving, reopening and closing", async () => {
    const id = await withAgent();
    await addTicketNote(agent, id, "Customer sounds upset");
    expect(JSON.stringify(await chatState(as(buyer), id))).not.toContain("sounds upset");
    await agentReply(agent, id, "Done.");
    await setChatStatus(agent, id, "RESOLVED");
    expect(await load(id)).toMatchObject({ status: "RESOLVED", liveChat: { resolvedBy: "HUMAN" } });
    await sendMessage(as(buyer), id, { body: "It still doesn't work", clientId: cid() });
    expect(await load(id)).toMatchObject({ status: "OPEN", assigneeId: agent.userId, liveChat: { resolvedBy: null, mode: "HUMAN" } });
    expect((await chatList(agent, "reopened")).total).toBe(1);
    await expect(setChatStatus(second, id, "CLOSED")).rejects.toThrow("Only the agent");
    await setChatStatus(agent, id, "CLOSED");
    await expect(sendMessage(as(buyer), id, { body: "Hello", clientId: cid() })).rejects.toThrow("has ended");
    await expect(setChatStatus(second, id, "OPEN")).rejects.toThrow("Only the agent");
    await setChatStatus(admin, id, "OPEN");
    expect(await load(id)).toMatchObject({ status: "OPEN", assigneeId: admin.userId });
  });

  it("escalates to administrators, and labels", async () => {
    const id = await withAgent();
    await escalateChat(agent, id, "Customer threatens the seller");
    expect(await db.notification.count({ where: { title: "A live chat was escalated", userId: { in: [owner.userId, admin.userId] } } })).toBe(2);
    await labelChat(agent, id, { topic: "SAFETY", tags: ["Lahore", "lahore ", "<b>x</b>"], priority: "URGENT" });
    expect(await load(id)).toMatchObject({ priority: "URGENT", liveChat: { topic: "SAFETY", tags: ["lahore", "bxb"] } });
    expect((await chatList(agent, "escalated", "lahore")).total).toBe(1);
    await expect(labelChat(agent, id, { topic: "MONEY" })).rejects.toThrow();
  });

  it("fills every section of the Support Centre", async () => {
    await start(as(buyer));
    const b = await start(as(other), "I need a human");
    await answerChat(as(other), b.id, null, never);
    const count = async (t: Parameters<typeof chatList>[1]) => (await chatList(agent, t)).total;
    expect([await count("live"), await count("ai"), await count("waiting"), await count("unassigned"), await count("unread"), await count("mine"), await count("human")]).toEqual([2, 1, 1, 1, 1, 0, 0]);
    await agentState(agent, b.id, { visible: true });
    expect(await count("unread")).toBe(0);
    await takeOver(agent, b.id);
    expect([await count("mine"), await count("human"), await count("waiting")]).toEqual([1, 1, 0]);
  });

  it("agents can't work on their own chat, and customers can't open the Support Centre", async () => {
    const { id } = await start(as(agent), "I need a human");
    await online(agent);
    await answerChat(as(agent), id, null, never);
    expect((await load(id)).assigneeId).toBeNull(); // the only one online is the customer
    await expect(takeOver(agent, id)).rejects.toThrow("your own request");
    await expect(agentState(agent, id)).rejects.toThrow("your own request");
    for (const f of [() => chatList(buyer, "live"), () => agentState(buyer, id), () => takeOver(buyer, id), () => agentReply(buyer, id, "x"), () => chatReport(buyer), () => presence(buyer, true), () => museOverview(buyer)]) await expect(f()).rejects.toThrow("permission");
  });
});

describe("keeping chats apart", () => {
  it("13. a guest session ends 24 hours after the last message", async () => {
    const { id, token } = await start(as(null));
    await db.liveChat.update({ where: { ticketId: id }, data: { guestExpiresAt: new Date(Date.now() - 1000) } });
    await expect(chatState(as(null, token), id)).rejects.toThrow("not found");
    await expect(sendMessage(as(null, token), id, { body: "Hi", clientId: cid() })).rejects.toThrow("not found");
    expect((await chatOverview(as(null, token))).chats).toEqual([]);
  });

  it("14. nobody can read or write another customer's chat", async () => {
    const mine = await start(as(buyer));
    const guest = await start(as(null));
    const wrong = [as(other), as(null), as(null, "x".repeat(43)), as(other, guest.token!.slice(1) + "x")];
    for (const v of wrong) for (const id of [mine.id, guest.id])
      for (const f of [() => chatState(v, id), () => sendMessage(v, id, { body: "Hi", clientId: cid() }), () => answerChat(v, id, null, never), () => requestHuman(v, id), () => endChat(v, id, true), () => rateChat(v, id, 1), () => sendFile(v, id, { bytes: PNG, name: "a.png", clientId: cid() })])
        await expect(f()).rejects.toThrow("not found");
    await expect(chatState(as(null, guest.token), mine.id)).rejects.toThrow("not found"); // a valid token opens one chat only
    expect((await chatOverview(as(other))).chats).toEqual([]);
    // An account ticket is not a chat, whoever owns it.
    const t = await db.supportTicket.create({ data: { userId: buyer.userId, subject: "Ticket", category: "Other" } });
    await expect(chatState(as(buyer), t.id)).rejects.toThrow("not found");
  });

  it("15. files: checked by content, opened only by the customer and agents", async () => {
    const { id } = await start(as(buyer));
    for (const [bytes, name] of [[Buffer.from("<svg onload=alert(1)>"), "x.png"], [Buffer.from("MZ\x90\x00"), "photo.jpg"]] as const) await expect(sendFile(as(buyer), id, { bytes, name, clientId: cid() })).rejects.toThrow("Send a JPG");
    await expect(sendFile(as(buyer), id, { bytes: Buffer.concat([PNG, Buffer.alloc(5 * 1024 * 1024)]), name: "big.png", clientId: cid() })).rejects.toThrow("up to 5 MB");
    const key = cid();
    await sendFile(as(buyer), id, { bytes: PNG, name: "../../my <photo>.exe", clientId: key });
    await sendFile(as(buyer), id, { bytes: PNG, name: "again.png", clientId: key });
    const file = (await load(id)).messages.at(-1)!.attachment!;
    expect(file).toMatchObject({ name: "....my photo.png", mime: "image/png" });
    expect(file.key).toMatch(new RegExp(`^private/chat-${id}/`));
    expect(Buffer.from((await readFile(as(buyer), file.id)).bytes).equals(PNG)).toBe(true);
    await readFile(as(agent), file.id);
    for (const v of [as(other), as(null), as(null, "x".repeat(43))]) await expect(readFile(v, file.id)).rejects.toThrow("not found");
    await answerChat(as(buyer), id, null, never); // the AI can't see files
    expect((await load(id)).liveChat!.handoverReason).toContain("file");
  });

  it("16. after a lost connection the browser gets what it missed, and receipts", async () => {
    const id = await withAgent();
    const before = await chatState(as(buyer), id);
    await sendMessage(as(buyer), id, { body: "Still there?", clientId: cid() });
    await agentReply(agent, id, "Yes, I'm here.");
    const s = await chatState(as(buyer), id, { since: new Date(before.now) });
    expect(s.messages.filter((m) => !before.messages.some((b) => b.id === m.id)).map((m) => m.body)).toEqual(["Still there?", "Yes, I'm here."]);
    expect((await agentState(agent, id)).readAt! < s.messages.at(-1)!.at).toBe(true); // delivered, not read
    await chatState(as(buyer), id, { visible: true });
    expect((await agentState(agent, id)).readAt! >= s.messages.at(-1)!.at).toBe(true);
    expect(s.readAt! >= s.messages.at(-2)!.at).toBe(true);
  });

  it("17. the same message sent again is stored once", async () => {
    const { id } = await start(as(buyer));
    const m = { body: "Hello again", clientId: cid() };
    await Promise.all([sendMessage(as(buyer), id, m), sendMessage(as(buyer), id, m), sendMessage(as(buyer), id, m)]);
    expect((await lines(id)).filter((l) => l.includes("Hello again"))).toHaveLength(1);
  });

  it("18. too many chats or messages are stopped, and text is cleaned", async () => {
    vi.stubEnv("VT_DISABLE_RATE_LIMIT", "0");
    const { id } = await start(as(buyer));
    const many = await Promise.allSettled(Array.from({ length: 25 }, (_, i) => sendMessage(as(buyer), id, { body: `m${i}`, clientId: cid() })));
    expect(many.filter((r) => r.status === "rejected").length).toBe(5);
    const starts = await Promise.allSettled(Array.from({ length: 12 }, () => start(as(null))));
    expect(starts.filter((r) => r.status === "rejected").length).toBe(2);
    vi.unstubAllEnvs();
    await expect(start(as(other), "x".repeat(2001))).rejects.toThrow("under 2,000");
    await expect(start(as(other), " \u202e ")).rejects.toThrow("Write a message");
  });
});

describe("Muse", () => {
  let session: ConnectorSession, token: string;
  const call = async (name: string, args: object = {}) => {
    const r = await callMuseTool(session, name, args);
    if (!r) throw new Error(`no tool ${name}`);
    if (!r.ok) throw new Error(r.error);
    return r.data as Record<string, never>;
  };
  const login = async (t = token) => authenticateConnector(`Bearer ${t}`, "203.0.113.9");
  beforeEach(async () => {
    await db.connectorKey.deleteMany({});
    await db.knowledgeProposal.deleteMany({});
    ({ token } = await createMuseKey(owner, { scopes: [...MUSE_SCOPE_KEYS], days: 7 }));
    session = await login();
  });

  it("is its own identity without permissions, and only a Super Admin can make its key", async () => {
    expect(session).toMatchObject({ kind: "MUSE_SUPPORT_ADMIN", actor: { name: "Muse Support", roles: [], isStaff: false } });
    expect(session.actor.permissions.size).toBe(0);
    expect(session.actor.userId).not.toBe(owner.userId);
    await expect(createMuseKey(admin, { scopes: [...MUSE_SCOPE_KEYS], days: 7 })).rejects.toThrow("Only a Super Admin");
    await expect(createMuseKey(owner, { scopes: ["role.manage"], days: 7 })).rejects.toThrow();
    // The two kinds of key don't open each other's tools.
    expect(await callConnectorTool(session, "get_marketplace_overview", {})).toBeNull();
    const k = await createConnectorKey(owner, { name: "Admin key", scopes: ["support:read"], days: 30 });
    const adminSession = await login(k.token);
    expect(museTools(adminSession)).toEqual([]);
    expect(await callMuseTool(adminSession, "list_conversations", {})).toBeNull();
    expect(await listConnectorKeys(owner)).toHaveLength(1); // Muse's key is managed on its own page
    // Even with a role by mistake, the key gives nothing more.
    const role = await db.role.findUniqueOrThrow({ where: { key: "super_admin" } });
    await db.userRole.create({ data: { userId: session.actor.userId, roleId: role.id } });
    expect((await login()).actor.permissions.size).toBe(0);
    await db.userRole.deleteMany({ where: { userId: session.actor.userId } });
  });

  it("has exactly the 13 permitted scopes, and each tool needs its own", async () => {
    expect(MUSE_SCOPE_KEYS).toHaveLength(13);
    expect(museTools(session).map((t) => t.name)).toEqual(["list_conversations", "get_conversation", "draft_reply", "send_approved_reply", "send_standard_answer", "assign_conversation", "reassign_conversation", "escalate_conversation", "tag_conversation", "get_support_analytics", "generate_support_report", "get_agent_status", "get_knowledge", "propose_knowledge_update"]);
    const narrow: ConnectorSession = { ...session, scopes: new Set(["support.conversations.read"]) };
    expect(museTools(narrow).map((t) => t.name)).toEqual(["list_conversations"]);
    expect(await callMuseTool(narrow, "get_conversation", { conversationId: "x" })).toBeNull();
  });

  it("9 + 10. classifies an urgent complaint, assigns and escalates it", async () => {
    const { id } = await start(as(buyer), "This seller sent me a broken lamp and is rude, call 0300 1234567 or ayesha@example.com");
    const c = await call("get_conversation", { conversationId: id });
    expect(JSON.stringify(c)).toContain("broken lamp");
    expect(JSON.stringify(c)).not.toMatch(/0300|ayesha@|Khan/); // first name only, contact details hidden
    await call("tag_conversation", { conversationId: id, topic: "COMPLAINT", priority: "URGENT", tags: ["broken item"] });
    expect(await call("tag_conversation", { conversationId: id, priority: "LOW" })).toMatchObject({ priority: "URGENT" }); // can't lower it
    await call("assign_conversation", { conversationId: id, agentId: agent.userId, note: "Angry customer" });
    await expect(call("assign_conversation", { conversationId: id, agentId: second.userId })).rejects.toThrow("already has");
    await expect(call("reassign_conversation", { conversationId: id, agentId: other.userId, note: "Wrong person" })).rejects.toThrow("support team");
    await call("reassign_conversation", { conversationId: id, agentId: second.userId, note: "Sana is busy" });
    await call("escalate_conversation", { conversationId: id, reason: "Repeated complaint" });
    expect(await load(id)).toMatchObject({ priority: "URGENT", assigneeId: second.userId, liveChat: { topic: "COMPLAINT", mode: "WAITING", tags: ["broken item"] } });
  });

  it("11. a prepared reply is sent only after a person approved exactly that text", async () => {
    const { id } = await start(as(buyer));
    const risky = await call("draft_reply", { conversationId: id, message: "We will refund you within 2 days." });
    expect((risky.problems as string[]).length).toBeGreaterThan(0);
    const d = await call("draft_reply", { conversationId: id, message: "Search for “leather jacket” at https://vintology.shop/search." });
    await expect(reviewDraft(agent, risky.draftId, true)).rejects.toThrow("already handled"); // replaced by the new one
    await expect(call("send_approved_reply", { draftId: d.draftId })).rejects.toThrow("not approved");
    expect((await chatState(as(buyer), id)).messages).toHaveLength(1);
    await expect(reviewDraft(buyer, d.draftId, true)).rejects.toThrow("permission");
    await reviewDraft(agent, d.draftId, true);
    await call("send_approved_reply", { draftId: d.draftId });
    await expect(call("send_approved_reply", { draftId: d.draftId })).rejects.toThrow("not approved");
    const s = await chatState(as(buyer), id);
    expect(s.messages.at(-1)).toMatchObject({ from: "ai", name: null, body: "Search for “leather jacket” at https://vintology.shop/search." });
    // Approved, but the customer wrote again: not sent.
    await sendMessage(as(buyer), id, { body: "Actually, a coat", clientId: cid() });
    const e = await call("draft_reply", { conversationId: id, message: "Search for “coat” at https://vintology.shop/search." });
    await reviewDraft(agent, e.draftId, true);
    await sendMessage(as(buyer), id, { body: "Never mind", clientId: cid() });
    await expect(call("send_approved_reply", { draftId: e.draftId })).rejects.toThrow("wrote again");
  });

  it("standard answers need the owner's switch and never go to a chat that needs a person", async () => {
    const { id } = await start(as(buyer));
    await expect(call("send_standard_answer", { conversationId: id, answer: "SELL" })).rejects.toThrow("switched off");
    await expect(saveChatSetting(agent, "museTemplates", true)).rejects.toThrow("Only a Super Admin");
    await saveChatSetting(owner, "museTemplates", true);
    await expect(call("send_standard_answer", { conversationId: id, answer: "ANYTHING_ELSE" })).rejects.toThrow("Invalid input");
    await call("send_standard_answer", { conversationId: id, answer: "SELL" });
    expect((await lines(id)).at(-1)).toContain("https://vintology.shop/sell");
    const b = await withAgent(as(other));
    await expect(call("send_standard_answer", { conversationId: b, answer: "SELL" })).rejects.toThrow("agent is in this chat");
  });

  it("reads only live chats", async () => {
    const t = await db.supportTicket.create({ data: { userId: buyer.userId, subject: "Private ticket", category: "Payment" } });
    for (const [name, extra] of [["get_conversation", {}], ["draft_reply", { message: "Hello there" }], ["assign_conversation", { agentId: agent.userId }], ["escalate_conversation", { reason: "Because of it" }]] as const) await expect(call(name, { conversationId: t.id, ...extra })).rejects.toThrow("not found");
    expect(JSON.stringify(await call("list_conversations"))).not.toContain(t.id);
  });

  it("reports, knowledge and suggestions that only the owner can accept", async () => {
    await withAgent();
    expect(await call("get_support_analytics", { days: 7 })).toMatchObject({ total: 1, handedOver: 1, aiResolved: 0 });
    expect(await call("generate_support_report")).toMatchObject({ days: 1, total: 1 });
    expect(JSON.stringify(await call("get_agent_status"))).not.toContain("@");
    await call("propose_knowledge_update", { title: "Parking", text: "Vintology has no physical shop.", reason: "Asked three times today" });
    const [p] = (await museOverview(owner)).proposals;
    expect(await call("get_knowledge")).toMatchObject({ ownerFacts: "" });
    await expect(reviewProposal(admin, p!.id, true)).rejects.toThrow("Only a Super Admin");
    await reviewProposal(owner, p!.id, true);
    expect((await emailSettings()).facts).toBe("- Vintology has no physical shop.");
    await expect(reviewProposal(owner, p!.id, true)).rejects.toThrow("already handled");
  });

  it("19. suspending or revoking works at once", async () => {
    await saveChatSetting(owner, "museSuspended", true);
    await expect(login()).rejects.toThrow("suspended");
    await saveChatSetting(owner, "museSuspended", false);
    await login();
    const [key] = (await museOverview(owner)).keys;
    await expect(revokeMuseKey(agent, key!.id)).rejects.toThrow("Only a Super Admin");
    await revokeMuseKey(owner, key!.id);
    await expect(login()).rejects.toThrow("revoked");
  });

  it("20. every privileged step is in the audit log under the right name", async () => {
    await db.auditLog.deleteMany({});
    const { id } = await start(as(buyer), "I need a human");
    await answerChat(as(buyer), id, null, never);
    await takeOver(agent, id);
    await agentReply(agent, id, "Hello");
    await escalateChat(agent, id, "Needs a decision");
    await transferChat(agent, id, second.userId);
    await setChatStatus(admin, id, "RESOLVED");
    await call("get_conversation", { conversationId: id });
    await callMuseTool(session, "assign_conversation", { conversationId: id, agentId: agent.userId });
    await saveChatSetting(owner, "museSuspended", true);
    await login().catch(() => {});
    const log = await db.auditLog.findMany({ orderBy: { createdAt: "asc" }, select: { action: true, actorId: true, after: true } });
    expect(log.filter((l) => l.actorId === agent.userId).map((l) => l.action)).toEqual(["chat.take_over", "chat.reply", "chat.escalate", "chat.transfer"]);
    expect(log.filter((l) => l.actorId === admin.userId).map((l) => l.action)).toEqual(["chat.status"]);
    expect(log.filter((l) => l.actorId === session.actor.userId).map((l) => [l.action, (l.after as { ok?: boolean }).ok])).toEqual([["muse.call", true], ["muse.call", false], ["muse.refused", undefined]]);
    expect(log.some((l) => l.actorId === owner.userId && l.action === "setting.update")).toBe(true);
    expect(JSON.stringify(log)).not.toContain("I need a human"); // the log says what was done, not what was written
  });
});

describe("the minute job", () => {
  it("hands over chats the AI never answered, reminds once, and closes quiet ones without calling them resolved", async () => {
    const { id } = await start(as(buyer));
    const later = (ms: number) => new Date(Date.now() + ms);
    await chatJobs(later(60_000));
    expect((await load(id)).liveChat!.mode).toBe("AI");
    await chatJobs(later(3 * 60_000));
    expect((await load(id)).liveChat!.handoverReason).toContain("didn't answer");
    await db.notification.deleteMany({});
    await chatJobs(later(11 * 60_000));
    await chatJobs(later(12 * 60_000));
    expect(await db.notification.count({ where: { userId: agent.userId, title: { contains: "still waiting" } } })).toBe(1);
    const b = await start(as(other));
    await answerChat(as(other), b.id, null, model());
    await chatJobs(later(25 * 3_600_000));
    expect(await load(b.id)).toMatchObject({ status: "CLOSED", liveChat: { resolvedBy: null } });
  });
});

vi.setConfig({ testTimeout: 20_000 });

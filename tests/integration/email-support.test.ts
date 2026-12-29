import { beforeEach, beforeAll, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import type { Actor } from "@/server/auth/actor";
import type { Email } from "@/server/mail";
import type { ModelRunner } from "@/server/services/assistant";
import { receiveEmail } from "@/server/services/email-inbox";
import { emailInbox, emailReport, emailSettings, escalateEmail, getEmailCase, processEmails, rejectReply, saveEmailSettings, saveReply, sendReplies, setEmailCategory, stopAutomaticReplies, type EmailSettings } from "@/server/services/email-support";
import { replyAsStaff, ticketQueue, updateTicket } from "@/server/services/support";
import { callConnectorTool, type ConnectorSession } from "@/server/services/connector";
import { POST as internalRoute } from "@/app/api/internal/email/route";
import { makeUser, resetDb } from "../support/factories";

/** Every scenario of task 041, section 13. No real AI and no real email: both are stand-ins. */

let agent: Actor, owner: Actor, shopper: Actor;
let outbox: Email[] = [];
let n = 0;
const transport = async (m: Email) => {
  outbox.push(m);
  return `<sent-${outbox.length}-${n}@cf.test>`;
};
const answer = (o: object = {}): ModelRunner => async () => (async function* () {
  yield JSON.stringify({ category: "BUYER_INQUIRY", priority: "NORMAL", sentiment: "NEUTRAL", senderType: "BUYER", language: "EN", action: "Answer the question", confidence: 0.95, needsHuman: false, reply: "You can look through all products by category at https://vintology.shop/categories, or search for one item at https://vintology.shop/search.", ...o });
})();
const broken: ModelRunner = async () => (async function* () { yield "sorry, I can't do that"; })();
const never: ModelRunner = async () => { throw new Error("the AI must not be asked"); };

type Mail = { from?: string; name?: string; subject?: string; text?: string; id?: string | null; extra?: string[]; verified?: boolean; envelopeFrom?: string; to?: string; at?: Date };
const receive = (m: Mail = {}) => {
  n += 1;
  const from = m.from ?? "ayesha@example.com";
  const raw = [
    `Authentication-Results: mx.cloudflare.net; dkim=pass; dmarc=${m.verified === false ? "fail" : "pass"} header.from=example.com`,
    ...(m.extra ?? []),
    `From: ${m.name ?? "Ayesha Khan"} <${from}>`, "To: support@vintology.shop", `Subject: =?utf-8?B?${Buffer.from(m.subject ?? "Question").toString("base64")}?=`,
    ...(m.id === null ? [] : [`Message-ID: ${m.id ?? `<m${n}@example.com>`}`]),
    ...(m.extra?.some((l) => /^content-type/i.test(l)) ? [] : ["MIME-Version: 1.0", "Content-Type: text/plain; charset=utf-8", "Content-Transfer-Encoding: base64"]),
    "", m.extra?.some((l) => /^content-type/i.test(l)) ? (m.text ?? "") : Buffer.from(m.text ?? `How can I find a product? ${n}`).toString("base64"),
  ].join("\r\n");
  return receiveEmail(new TextEncoder().encode(raw), { from: m.envelopeFrom ?? from, to: m.to ?? "support@vintology.shop", truncated: false }, m.at);
};
const stored = async (m?: Mail) => {
  const r = await receive(m);
  if (!r.stored) throw new Error(r.reason);
  return r.ticketId;
};
const load = async (id: string) => {
  const c = await db.emailCase.findUniqueOrThrow({ where: { ticketId: id }, include: { ticket: true, emails: { orderBy: { receivedAt: "asc" } }, replies: { orderBy: { createdAt: "asc" } } } });
  return { ...c, draft: c.replies.find((r) => r.status === "DRAFT") ?? null };
};
/** Receive one email and let the assistant read it. */
const handle = async (m: Mail, runner: ModelRunner = answer()) => {
  const id = await stored(m);
  await processEmails(5, runner);
  return load(id);
};
const auto = (o: Partial<EmailSettings> = {}): EmailSettings => ({ mode: "SAFE_AUTO", allowed: ["BUYER_INQUIRY", "SELLER_REGISTRATION"], acknowledge: false, ackHours: 24, hourlyLimit: 20, minConfidence: 0.8, facts: "", ...o });
const seen = async (id: string) => (await load(id)).emails.filter((e) => !e.noReplyReason).at(-1)?.id;
const approve = async (id: string, body?: string, who = agent) => {
  const c = await load(id);
  return saveReply(who, id, { replyId: c.draft?.id, seenEmailId: await seen(id), body: body ?? c.draft!.body, send: true });
};

beforeAll(async () => {
  await resetDb();
  agent = await makeUser(["support"], "Sam Agent");
  owner = await makeUser(["super_admin"], "Ola Owner");
  shopper = await makeUser(["shopper"], "Nadia Shopper");
});
beforeEach(async () => {
  outbox = [];
  await db.supportTicket.deleteMany({ where: { source: "EMAIL" } });
  await db.platformSetting.deleteMany({ where: { key: { startsWith: "email." } } });
  await db.notification.deleteMany({});
});

describe("ordinary questions, manual approval (the default)", () => {
  it("English: a draft waits for a person and nothing is sent", async () => {
    expect((await emailSettings()).mode).toBe("MANUAL");
    const c = await handle({ text: "Where can I look for vintage watches?" });
    expect(c).toMatchObject({ category: "BUYER_INQUIRY", aiCategory: "BUYER_INQUIRY", language: "EN", senderType: "BUYER", escalatedReason: null });
    expect(c.draft).toMatchObject({ kind: "AI", problems: [], subject: "Re: Question" });
    expect(c.draft!.body).toMatch(/^Hello Ayesha Khan,\n\nYou can look[\s\S]*Vintology Support Team\nsupport@vintology\.shop$/);
    expect(c.emails[0]!.outcome).toBe("Waiting for a person: Automatic replies are off");
    expect(await sendReplies(5, transport)).toBe(0);
    expect(await db.notification.count({ where: { userId: agent.userId, title: "An email reply is ready to check" } })).toBe(1);
    expect(await db.auditLog.count({ where: { entityId: c.ticketId, action: "email.draft" } })).toBe(1);
  });
  it("Urdu", async () => {
    const c = await handle({ text: "السلام علیکم، میں پرانی گھڑیاں کہاں دیکھ سکتا ہوں؟" }, answer({ language: "UR", reply: "آپ تمام چیزیں یہاں دیکھ سکتے ہیں: https://vintology.shop/categories اور تلاش یہاں کر سکتے ہیں: https://vintology.shop/search" }));
    expect(c.language).toBe("UR");
    expect(c.draft!.body).toMatch(/^السلام علیکم Ayesha Khan،[\s\S]*آپ تمام[\s\S]*ونٹولوجی سپورٹ ٹیم/);
  });
  it("Roman Urdu", async () => {
    const c = await handle({ text: "Assalam o alaikum, mujhe purani ghari kahan mil sakti hai?" }, answer({ language: "ROMAN_UR", reply: "Aap tamam cheezein yahan dekh sakte hain: https://vintology.shop/categories aur search bhi kar sakte hain." }));
    expect(c.language).toBe("ROMAN_UR");
    expect(c.draft!.body).toMatch(/^Assalam o Alaikum Ayesha Khan,[\s\S]*Shukriya,/);
  });
  it("an AI reply in the wrong language is replaced by the standard text in the right one", async () => {
    const c = await handle({ text: "السلام علیکم، میں پرانی گھڑیاں کہاں دیکھ سکتا ہوں؟" });
    expect(c.draft).toMatchObject({ kind: "TEMPLATE", problems: ["Not written in Urdu"] });
    expect(c.draft!.body).toContain("ہماری سپورٹ ٹیم");
  });
});

describe("topics from the spec", () => {
  it("seller registration", async () => {
    const c = await handle({ text: "How do I open a store on Vintology?" }, answer({ category: "SELLER_REGISTRATION", senderType: "SELLER", reply: "Open https://vintology.shop/sell, choose how you want to sell and create your account. Our team reviews every seller by hand." }));
    expect(c).toMatchObject({ category: "SELLER_REGISTRATION", senderType: "SELLER", escalatedReason: null });
    expect(c.draft!.kind).toBe("AI");
  });
  it("promotion prices are never given, even if the AI invents one", async () => {
    const c = await handle({ text: "What does a featured product cost?" }, answer({ category: "PROMOTION", reply: "A featured product costs Rs 1234 for seven days. You can start today from your seller dashboard." }));
    expect(c.draft).toMatchObject({ kind: "TEMPLATE", problems: expect.arrayContaining(["Mentions an amount or a percentage"]) });
    expect(c.draft!.body).not.toMatch(/1234|\bRs\b/);
    expect(c.draft!.aiBody).toContain("1234"); // staff can see what was held back
  });
  it("delivery", async () => {
    const c = await handle({ text: "Do sellers deliver to Quetta?" }, answer({ category: "ORDER_DELIVERY", needsHuman: false, reply: "Delivery on Vintology is arranged by each seller, so please ask the seller of the item about Quetta." }));
    expect(c.draft!.body).toContain("arranged by each seller");
  });
  it.each([
    ["refund", "Please refund my order, the shoes do not fit", "RETURNS_REFUNDS", "Refund or return"],
    ["payment dispute", "I was charged twice for one order", "PAYMENT", "Payment"],
    ["fraud", "This store is a scam, the watch is fake", "PRODUCT_COMPLAINT", "Fraud"],
    ["account deletion", "Delete my account and all my data", "PRIVACY", "Personal data or account deletion"],
    ["seller decision", "Why was my shop rejected?", "SELLER_VERIFICATION", "Seller decision"],
  ])("%s always goes to a person, even in automatic mode and if the AI says otherwise", async (_, text, category, reason) => {
    await saveEmailSettings(owner, auto());
    for (const said of [category, "BUYER_INQUIRY"]) {
      const c = await handle({ from: `${said.toLowerCase()}@example.com`, text }, answer({ category: said }));
      expect(c.escalatedReason).toContain(reason);
      expect(c.replies.every((r) => !r.automatic && r.status === "DRAFT")).toBe(true);
    }
    expect(await sendReplies(5, transport)).toBe(0);
    expect(await db.notification.count({ where: { userId: agent.userId, title: "An email needs a person" } })).toBe(2);
  });
  it("spam is closed without a draft, a known customer is never treated as spam", async () => {
    const spam = await handle({ from: "seo@example.com", text: "We offer SEO services and backlinks" }, answer({ category: "SPAM", reply: "" }));
    expect(spam).toMatchObject({ isSpam: true, draft: null, ticket: { status: "RESOLVED" } });
    // the AI alone can't hide someone's email
    const maybe = await handle({ from: "zara@example.com", text: "Please see my file." }, answer({ category: "SPAM", reply: "" }));
    expect(maybe).toMatchObject({ isSpam: true, draft: null, ticket: { status: "OPEN", priority: "LOW" } });
    const email = (await db.user.findUniqueOrThrow({ where: { id: shopper.userId } })).email;
    const c = await handle({ from: email, text: "Look at my new shop please" }, answer({ category: "SPAM", reply: "" }));
    expect(c).toMatchObject({ isSpam: false, customerId: shopper.userId, ticket: { status: "OPEN" } });
  });
  it("an unsure AI, a broken AI and an unsupported language go to a person", async () => {
    await saveEmailSettings(owner, auto());
    expect(await handle({ from: "a1@example.com" }, answer({ confidence: 0.4 }))).toMatchObject({ escalatedReason: "The AI wasn't sure enough" });
    expect(await handle({ from: "a2@example.com" }, answer({ needsHuman: true }))).toMatchObject({ escalatedReason: "The AI couldn't answer this from the approved facts" });
    expect((await handle({ from: "a4@example.com", text: "Wo kann ich Uhren finden?" }, answer({ language: "OTHER", reply: "Alle Produkte finden Sie unter https://vintology.shop/categories in unserem Katalog." }))).draft!.kind).toBe("TEMPLATE");
    const id = await stored({ from: "a3@example.com" });
    for (let i = 0; i < 3; i++) {
      await processEmails(1, broken, new Date(Date.now() + i * 6 * 60_000));
      expect((await load(id)).emails[0]!.status).toBe(i < 2 ? "NEW" : "DONE");
    }
    expect(await load(id)).toMatchObject({ escalatedReason: "The AI gave no usable answer", draft: { kind: "TEMPLATE" } });
    expect(await sendReplies(9, transport)).toBe(0);
  });
});

describe("conversations and duplicates", () => {
  it("stores a redelivered email once", async () => {
    const id = await stored({ id: "<same@example.com>", text: "One" });
    expect(await receive({ id: "<same@example.com>", text: "One" })).toEqual({ stored: true, ticketId: id, repeated: true });
    expect((await load(id)).emails).toHaveLength(1);
  });
  it("the same message sent again is kept but not answered twice", async () => {
    const id = await stored({ text: "Where is the help page?" });
    expect(await stored({ text: "Where is the help page?" })).toBe(id);
    expect((await load(id)).emails.map((e) => e.noReplyReason)).toEqual([null, "DUPLICATE"]);
    expect(await processEmails(5, answer())).toBe(1);
  });
  it("two emails arriving together open one case", async () => {
    const ids = await Promise.all([1, 2, 3].map((i) => stored({ subject: "Together", text: `part ${i}` })));
    expect(new Set(ids).size).toBe(1);
  });
  it("a follow-up joins its thread, reopens it and gives the AI the history", async () => {
    const id = (await handle({ subject: "Watches", text: "Do you have watches?" })).ticketId;
    await approve(id);
    await sendReplies(5, transport);
    expect(await load(id)).toMatchObject({ ticket: { status: "PENDING", waitingSince: null, assigneeId: agent.userId } });
    expect(outbox[0]).toMatchObject({ to: "ayesha@example.com", subject: "Re: Watches", support: { headers: { "In-Reply-To": expect.stringMatching(/^<m\d+@example\.com>$/) } } });
    expect(outbox[0]!.support!.headers).not.toHaveProperty("Auto-Submitted");
    await updateTicket(agent, id, { status: "RESOLVED" });
    const ours = (await load(id)).replies.find((r) => r.status === "SENT")!.providerId!;
    let asked = "";
    const spy: ModelRunner = async (...a) => { asked = a[1].map((m) => m.content).join("\n"); return answer()(...a); };
    const c = await handle({ subject: "completely different", text: "Thanks, and clocks?", extra: [`In-Reply-To: ${ours}`] }, spy);
    expect(c.ticketId).toBe(id);
    expect(c.ticket.status).toBe("OPEN");
    expect(asked).toContain("CUSTOMER: Do you have watches?");
    expect(asked).toContain("VINTOLOGY: Hello Ayesha Khan");
    // same subject without headers also joins
    expect(await stored({ subject: "RE: Watches", text: "One more thing" })).toBe(id);
  });
  it("a stranger can't enter somebody else's conversation with its message ID", async () => {
    const id = await stored({ id: "<private@example.com>" });
    expect(await stored({ from: "mallory@example.com", extra: ["In-Reply-To: <private@example.com>"] })).not.toBe(id);
  });
  it("a closed case stays closed; the next email opens a new one", async () => {
    const id = await stored({ subject: "Old" });
    await updateTicket(agent, id, { status: "CLOSED" });
    expect(await stored({ subject: "Re: Old", text: "again" })).not.toBe(id);
  });
  it("a new email replaces the old draft, and approving the old page is refused", async () => {
    const id = (await handle({ subject: "Shoes" })).ticketId;
    const old = { replyId: (await load(id)).draft!.id, seenEmailId: await seen(id) };
    await handle({ subject: "Shoes", text: "Forget that, how do I sell?" });
    expect((await load(id)).replies.map((r) => r.status)).toEqual(["REPLACED", "DRAFT"]);
    await expect(saveReply(agent, id, { ...old, body: "An answer to the first email only.", send: true })).rejects.toThrow("The customer wrote again");
  });
});

describe("mail that must never be answered", () => {
  it.each<[string, Mail]>([
    ["OWN", { from: "support@vintology.shop" }], ["OWN", { extra: ["X-Vintology-Reply: 1"] }], ["NO_REPLY_ADDRESS", { from: "no-reply@bank.example" }],
    ["AUTOMATED", { extra: ["Auto-Submitted: auto-replied"] }], ["AUTOMATED", { envelopeFrom: "<>" }], ["MAILING_LIST", { extra: ["List-Unsubscribe: <https://x.example>"] }],
  ])("%s", async (reason, mail) => {
    await saveEmailSettings(owner, auto({ acknowledge: true }));
    const c = await handle(mail, never);
    expect(c).toMatchObject({ emails: [{ noReplyReason: reason, status: "SKIPPED" }], replies: [], ticket: { status: "RESOLVED" } });
  });
  it("an out-of-office reply doesn't reopen or restart a conversation", async () => {
    const id = (await handle({ subject: "Loop" })).ticketId;
    await approve(id);
    await sendReplies(5, transport);
    expect(await stored({ subject: "Automatic reply: Loop", extra: ["Auto-Submitted: auto-replied", `In-Reply-To: ${(await load(id)).replies[0]!.providerId}`] })).toBe(id);
    expect((await load(id)).ticket.status).toBe("PENDING");
    expect(await processEmails(5, never)).toBe(0);
  });
  it("stops reading a flood and then stops storing it", async () => {
    for (let i = 0; i < 12; i++) await stored({ from: "flood@example.com", subject: `s${i}`, text: `text ${i}` });
    expect(await db.emailIncoming.count({ where: { fromEmail: "flood@example.com", noReplyReason: "FLOOD" } })).toBe(2);
    for (let i = 12; i < 50; i++) await receive({ from: "flood@example.com", subject: "s", text: `text ${i}` });
    expect(await receive({ from: "flood@example.com", text: "one more" })).toMatchObject({ stored: false });
  });
  it("only takes mail for the support address", async () => expect(await receive({ to: "sales@vintology.shop" })).toMatchObject({ stored: false }));
});

describe("automatic replies", () => {
  it("need the owner; anyone in support can stop them", async () => {
    await expect(saveEmailSettings(agent, auto())).rejects.toThrow("Only a Super Admin");
    await expect(saveEmailSettings(owner, auto({ allowed: [] }))).rejects.toThrow("Choose at least one topic");
    await saveEmailSettings(owner, { ...auto(), allowed: ["BUYER_INQUIRY", "PAYMENT", "RETURNS_REFUNDS"] });
    expect((await emailSettings()).allowed).toEqual(["BUYER_INQUIRY"]);
    const id = (await handle({})).ticketId;
    expect((await load(id)).replies).toMatchObject([{ status: "QUEUED", automatic: true, approvedById: null }]);
    await stopAutomaticReplies(agent);
    expect((await emailSettings()).mode).toBe("MANUAL");
    expect((await load(id)).replies).toMatchObject([{ status: "DRAFT", automatic: false }]);
    expect(await sendReplies(5, transport)).toBe(0);
    expect(await db.auditLog.count({ where: { action: "email.automatic_stopped", actorId: agent.userId } })).toBe(1);
  });
  it("answers an allowed, verified, certain question once and marks it as automatic", async () => {
    await saveEmailSettings(owner, auto());
    const c = await handle({});
    expect(await sendReplies(5, transport)).toBe(1);
    expect(await sendReplies(5, transport)).toBe(0);
    expect(outbox[0]!.support!.headers).toMatchObject({ "Auto-Submitted": "auto-replied", "X-Vintology-Reply": "1" });
    expect(await load(c.ticketId)).toMatchObject({ ticket: { status: "PENDING", firstResponseAt: null }, replies: [{ status: "SENT" }] });
  });
  it.each<[string, Mail, object]>([
    ["unverified sender", { verified: false }, {}],
    ["another Reply-To address", { extra: ["Reply-To: other@example.com"] }, {}],
    ["topic the owner didn't allow", {}, { category: "LISTING_HELP" }],
    ["topic that is never automatic", {}, { category: "PROMOTION" }],
    ["reply with a promise", {}, { reply: "Our team will answer you within 24 hours, thank you for your patience with us." }],
    ["reply with a foreign link", {}, { reply: "Please look at https://evil.example/login and sign in there with your account." }],
  ])("not for: %s", async (_, mail, ai) => {
    await saveEmailSettings(owner, auto({ acknowledge: false }));
    expect((await handle(mail, answer(ai))).replies).toMatchObject([{ status: "DRAFT", automatic: false }]);
  });
  it("not for a risky attachment", async () => {
    await saveEmailSettings(owner, auto());
    const c = await handle({ extra: ["MIME-Version: 1.0", 'Content-Type: multipart/mixed; boundary="b"'], text: '--b\r\nContent-Type: text/plain\r\n\r\nWhere can I find watches?\r\n--b\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename="invoice.pdf.exe"\r\n\r\nMZ\r\n--b--' });
    expect(c.emails[0]!.attachments).toEqual([expect.objectContaining({ name: "invoice.pdf.exe", risky: true })]);
    expect(c).toMatchObject({ escalatedReason: "Has a risky attachment", replies: [{ status: "DRAFT" }] });
  });
  it("respects the hourly limit, the limit per sender and a person who has taken over", async () => {
    await saveEmailSettings(owner, auto({ hourlyLimit: 4 }));
    for (let i = 0; i < 4; i++) await handle({ subject: `q${i}`, text: `question ${i}` });
    expect(await db.emailReply.count({ where: { automatic: true } })).toBe(3);
    await handle({ from: "b@example.com" });
    await handle({ from: "c@example.com" });
    expect(await db.emailReply.count({ where: { automatic: true } })).toBe(4);
    await saveEmailSettings(owner, auto({ hourlyLimit: 50 }));
    const id = await stored({ from: "d@example.com" });
    await updateTicket(agent, id, { assigneeId: agent.userId });
    await processEmails(5, answer());
    expect((await load(id)).emails[0]!.outcome).toContain("A person is already handling");
  });
  it("sends one acknowledgement per conversation in the chosen time", async () => {
    await saveEmailSettings(owner, auto({ allowed: [], acknowledge: true }));
    const c = await handle({ subject: "Refund", text: "I want a refund" }, answer({ category: "RETURNS_REFUNDS", needsHuman: true, reply: "" }));
    await handle({ subject: "Refund", text: "Hello? I want my refund now" }, answer({ category: "RETURNS_REFUNDS", needsHuman: true, reply: "" }));
    await sendReplies(9, transport);
    expect(outbox).toHaveLength(1);
    expect(outbox[0]!.text).toContain("passed it to our support team");
    expect(await load(c.ticketId)).toMatchObject({ ticket: { status: "OPEN" }, escalatedReason: "Refund or return" }); // still our turn
  });
});

describe("sending problems", () => {
  const failing = (code?: string) => async () => { throw Object.assign(new Error("no"), code ? { code } : {}); };
  const ready = async () => { const id = (await handle({})).ticketId; await approve(id); return id; };
  const reply = async (id: string) => (await load(id)).replies.at(-1)!;
  it("retries a refused email, then reports it as failed and lets a person try again", async () => {
    const id = await ready();
    for (let i = 0; i < 3; i++) await sendReplies(1, failing("E_DELIVERY_FAILED"), new Date(Date.now() + i * 3_600_000));
    expect(await reply(id)).toMatchObject({ status: "FAILED", attempts: 3, lastError: "The receiving mail server refused the email" });
    expect(await db.notification.count({ where: { userId: agent.userId, title: "An email reply wasn't sent" } })).toBe(1);
    expect((await emailInbox(agent, { tab: "failed" })).rows).toHaveLength(1);
    const r = await reply(id);
    await saveReply(agent, id, { replyId: r.id, seenEmailId: await seen(id), body: r.body, send: true });
    expect(await sendReplies(1, transport)).toBe(1);
  });
  it("waits, without using up attempts, when the plan or a limit is the problem", async () => {
    const id = await ready();
    await sendReplies(1, failing("E_RECIPIENT_PLAN_RESTRICTED"));
    expect(await reply(id)).toMatchObject({ status: "QUEUED", attempts: 0, lastError: expect.stringContaining("plan") });
    expect(await sendReplies(1, transport)).toBe(0);
    expect(await sendReplies(1, transport, new Date(Date.now() + 16 * 60_000))).toBe(1);
  });
  it("never sends twice when the result is unknown", async () => {
    const id = await ready();
    await sendReplies(1, failing());
    expect(await reply(id)).toMatchObject({ status: "FAILED", lastError: expect.stringContaining("may have been sent") });
    const other = (await handle({ from: "z@example.com" })).ticketId;
    await approve(other);
    await db.emailReply.updateMany({ where: { ticketId: other }, data: { status: "SENDING", updatedAt: new Date(Date.now() - 11 * 60_000) } });
    expect(await sendReplies(5, transport)).toBe(0);
    expect((await reply(other)).status).toBe("FAILED");
  });
  it("two runs at once send each reply once", async () => {
    for (let i = 0; i < 4; i++) { const id = (await handle({ from: `r${i}@example.com` })).ticketId; await approve(id); }
    await Promise.all([sendReplies(4, transport), sendReplies(4, transport), sendReplies(4, transport)]);
    expect(outbox.map((m) => m.to).sort()).toEqual([0, 1, 2, 3].map((i) => `r${i}@example.com`));
  });
  it("the database refuses a reply nobody approved", async () => {
    const id = (await handle({})).ticketId;
    await expect(db.emailReply.updateMany({ where: { ticketId: id }, data: { status: "QUEUED" } })).rejects.toThrow(/email_replies_approval_check/);
  });
});

describe("the admin section", () => {
  it("is closed to customers, sellers and visitors", async () => {
    const id = (await handle({})).ticketId;
    const vendor = await makeUser(["vendor"], "Vera Vendor");
    for (const who of [shopper, vendor]) {
      for (const attempt of [() => emailInbox(who), () => getEmailCase(who, id), () => emailReport(who), () => stopAutomaticReplies(who), () => saveEmailSettings(who, auto()), () => rejectReply(who, id, "x"), () => escalateEmail(who, id, "reason"), () => setEmailCategory(who, id, "OTHER"), () => saveReply(who, id, { body: "A long enough reply body.", send: true })])
        await expect(attempt()).rejects.toMatchObject({ code: "FORBIDDEN" });
    }
  });
  it("staff can't work on their own email", async () => {
    const mine = (await db.user.findUniqueOrThrow({ where: { id: agent.userId } })).email;
    const id = (await handle({ from: mine })).ticketId;
    await expect(approve(id)).rejects.toThrow("your own request");
    await approve(id, undefined, owner);
  });
  it("an unverified sender isn't linked to the account with that address", async () => {
    const email = (await db.user.findUniqueOrThrow({ where: { id: shopper.userId } })).email;
    expect((await handle({ from: email, verified: false })).customerId).toBeNull();
  });
  it("edit, reject, write by hand, escalate, correct the topic", async () => {
    const id = (await handle({})).ticketId;
    const first = (await load(id)).draft!;
    await saveReply(agent, id, { replyId: first.id, seenEmailId: await seen(id), body: "This will cost Rs 500, dear customer. Thank you for writing to us.", send: false });
    expect((await load(id)).draft).toMatchObject({ kind: "STAFF", problems: ["Mentions an amount or a percentage"], aiBody: first.aiBody });
    await expect(approve(id, "Dear [name], thank you for writing.")).rejects.toThrow("gap");
    await rejectReply(agent, id, first.id);
    await escalateEmail(agent, id, "Needs the owner");
    expect(await load(id)).toMatchObject({ escalatedReason: "Needs the owner", ticket: { priority: "HIGH" }, draft: null });
    await setEmailCategory(agent, id, "LISTING_HELP");
    await approve(id, "Here is a reply that I wrote by hand.");
    expect((await load(id)).replies.at(-1)).toMatchObject({ kind: "STAFF", status: "QUEUED", approvedById: agent.userId });
    const actions = (await getEmailCase(agent, id)).history.map((h) => h.action);
    for (const a of ["email.edit", "email.reject", "email.escalate", "email.category", "email.approve"]) expect(actions).toContain(a);
  });
  it("marking as spam closes the case and undoing it reopens it", async () => {
    const id = (await handle({})).ticketId;
    await setEmailCategory(agent, id, "SPAM");
    expect(await load(id)).toMatchObject({ isSpam: true, draft: null, ticket: { status: "RESOLVED" } });
    await setEmailCategory(agent, id, "OTHER");
    expect(await load(id)).toMatchObject({ isSpam: false, ticket: { status: "OPEN" } });
  });
  it("search and filters", async () => {
    await handle({ from: "x@example.com", subject: "Blue teapot", text: "unusual-word here" });
    await handle({ from: "y@example.com", text: "I want a refund" }, answer({ category: "RETURNS_REFUNDS" }));
    const find = async (f: object) => (await emailInbox(agent, f)).rows.map((r) => r.ticket.contactEmail);
    expect(await find({ q: "teapot" })).toEqual(["x@example.com"]);
    expect(await find({ q: "unusual-word" })).toEqual(["x@example.com"]);
    expect(await find({ category: "RETURNS_REFUNDS" })).toEqual(["y@example.com"]);
    expect(await find({ tab: "escalated" })).toEqual(["y@example.com"]);
    expect(await find({ priority: "HIGH" })).toEqual(["y@example.com"]);
    expect(await find({ assignee: "me" })).toEqual([]);
    expect((await emailInbox(agent, { tab: "approval" })).counts).toMatchObject({ inbox: 2, approval: 2, escalated: 1, failed: 0, new: 0 });
    expect((await ticketQueue(agent, { source: "EMAIL" })).total).toBe(2);
  });
  it("the ticket page can't pretend to have answered, and the Muse connector can't see emails", async () => {
    const id = (await handle({})).ticketId;
    await expect(replyAsStaff(agent, id, "Hello there")).rejects.toThrow("Email support");
    expect(await callConnectorTool({ keyId: "test", actor: owner, scopes: new Set(["support:read"]) } as ConnectorSession, "get_support_ticket", { ticketId: id })).toMatchObject({ ok: false });
  });
  it("reports count records and nothing else", async () => {
    expect(await emailReport(agent)).toMatchObject({ emails: 0, cases: 0, response: null, resolution: null, checked: 0 });
    const a = (await handle({ from: "p@example.com" })).ticketId;
    await approve(a);
    await sendReplies(5, transport);
    const b = (await handle({ from: "q@example.com", text: "I want a refund" }, answer({ category: "BUYER_INQUIRY", senderType: "SELLER" }))).ticketId;
    await setEmailCategory(agent, a, "BUYER_INQUIRY");
    await setEmailCategory(agent, b, "RETURNS_REFUNDS");
    await handle({ from: "no-reply@x.example" });
    await handle({ from: "s@example.com" }, answer({ category: "SPAM" }));
    expect(await emailReport(agent)).toMatchObject({ emails: 4, cases: 2, buyers: 1, sellers: 1, auto: 0, reviewed: 1, escalated: 1, unanswered: 1, checked: 2, correct: 1, failed: 0, spam: 1, response: expect.any(Number) });
  });
});

it("the internal address can't be reached from outside", async () => {
  expect((await internalRoute(new Request("https://shop.test/api/internal/email", { method: "POST", body: "x", headers: { authorization: "Bearer guess" } }))).status).toBe(404);
});
it("odd emails are stored safely", async () => {
  const c = await load(await stored({ subject: "", text: "a\u0000b", id: null }));
  expect(c.emails[0]).toMatchObject({ subject: "(no subject)", body: "ab", messageId: null });
  const html = await load(await stored({ from: "h@example.com", extra: ["MIME-Version: 1.0", "Content-Type: text/html; charset=utf-8"], text: "<style>x{}</style><script>alert(1)</script><p>Hello &amp; <b>welcome</b></p><p>Two</p>" }));
  expect(html.emails[0]!.body).toMatch(/^Hello & welcome\s+Two$/);
});

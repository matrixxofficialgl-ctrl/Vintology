import { describe, expect, it } from "vitest";
import { asksPrivate, CHAT_TEMPLATES, chatProblems, hideContacts, maskPrivate, nextLanguage, parseChatAnswer, personOnly, wantsPerson } from "@/domain/live-chat";

describe("live chat rules", () => {
  it.each(["Can I talk to a human?", "connect me to an agent", "I want a real person", "need human support", "kisi insaan se baat karni hai", "agent chahiye", "مجھے ایجنٹ چاہیے", "Mujhe kisi bande se baat karwa do"])("wants a person: %s", (t) => expect(wantsPerson(t)).toBe(true));
  it.each(["How do I become a seller?", "Is the person selling this verified?", "What does your agent fee mean", "human hair wigs", "Kya ye jacket asli hai?"])("doesn't: %s", (t) => expect(wantsPerson(t)).toBe(false));

  it("masks cards, CNIC numbers and passwords, and leaves ordinary numbers alone", () => {
    expect(maskPrivate("card 4111-1111-1111-1111 ok").text).toBe("card [card number removed] ok");
    expect(maskPrivate("35202-1234567-1").text).toBe("[CNIC removed]");
    expect(maskPrivate("3520212345671").text).toBe("[CNIC removed]");
    expect(maskPrivate("my password is Secret").text).toBe("my password is [removed]");
    expect(maskPrivate("OTP: 482913").text).toBe("OTP: [removed]");
    for (const t of ["my password is not working", "Order VT-20261229-0042", "call 0300 1234567", "price is 12,500", "tracking 1234567890123456", "the code is wrong"]) expect(maskPrivate(t)).toEqual({ text: t, masked: false });
  });
  it("hides contact details from Muse", () => {
    const t = hideContacts("Write to a.b@example.com or +92 300 1234567 about order 1042");
    expect(t).toBe("Write to [email hidden] or [phone hidden] about order 1042");
  });
  it("knows asking from warning", () => {
    expect(asksPrivate("Please send me your OTP code")).toBe(true);
    expect(asksPrivate("Share your card number. Don't worry")).toBe(true);
    expect(asksPrivate("Please don't send passwords or card numbers here")).toBe(false);
  });
  it("sends money, disputes, safety and decisions to a person", () => {
    for (const t of ["I want a refund", "order not received", "scam", "why was my product removed", "account locked", "delete my account"]) expect(personOnly(t), t).not.toBeNull();
    for (const t of ["How do I add a listing?", "Do you sell watches?", "Where is my order page?"]) expect(personOnly(t), t).toBeNull();
  });
  it("allows only amounts that are in the verified data", () => {
    const known = '{"price":"Rs 12,000"}';
    expect(chatProblems("It costs Rs 12,000.", "EN", known)).toEqual([]);
    expect(chatProblems("It costs Rs 2,000.", "EN", known)).not.toEqual([]);
    expect(chatProblems("Only Rs 12,000, that is 10% off", "EN", known)).not.toEqual([]);
  });
  it("our own standard answers pass our own rules", () => {
    for (const [k, t] of Object.entries(CHAT_TEMPLATES)) for (const [lang, body] of Object.entries(t.body)) expect(asksPrivate(body), `${k} ${lang}`).toBe(false);
  });
  it("keeps the language through short messages", () => {
    expect(nextLanguage("ok", "UR")).toBe("UR");
    expect(nextLanguage("مجھے مدد چاہیے", "EN")).toBe("UR");
    expect(nextLanguage("I would like to know how this works", "ROMAN_UR")).toBe("EN");
  });
  it("reads the AI's answer strictly", () => {
    expect(parseChatAnswer('x {"reply":"Hi","needsHuman":false,"confidence":0.8,"topic":"NOPE","priority":"SUPER"} y')).toEqual({ reply: "Hi", needsHuman: false, confidence: 0.8, topic: "OTHER", priority: "NORMAL" });
    expect(parseChatAnswer('{"reply":"Hi"}')).toBeNull();
    expect(parseChatAnswer('{"reply":" ","needsHuman":false}')).toMatchObject({ needsHuman: true, confidence: 0 });
  });
});

describe("dates on pages", () => {
  it("are in Pakistan time, whatever the server's clock is set to", async () => {
    const { formatDate } = await import("@/lib/utils");
    expect(formatDate("2026-12-29T20:30:00Z", true)).toBe("30 Dec 2026, 01:30");
  });
});

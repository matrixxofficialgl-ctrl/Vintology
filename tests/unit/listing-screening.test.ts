import { describe, expect, it } from "vitest";
import { normaliseForScreening, screenListingText } from "@/domain/listing-screening";

describe("listing keyword screening", () => {
  it("passes an ordinary listing", () => {
    const r = screenListingText({
      title: "Vintage leather jacket, size M",
      description: "Genuine leather, lightly worn. Collection from Lahore or delivery across Pakistan.",
      specs: [{ name: "Material", value: "Leather" }],
    });
    expect(r).toEqual({ flagged: false, categories: [] });
  });

  it("does not fire on substrings inside other words", () => {
    // "begun" contains "gun"; "adult" clothing alone is not adult content.
    const r = screenListingText({ title: "Adult size winter coat", description: "Sale has begun, grab a bargain." });
    expect(r.flagged).toBe(false);
  });

  it.each([
    ["counterfeit", "Rolex replica watch, AAA quality"],
    ["weapons", "9mm pistol for sale with ammunition"],
    ["drugs", "Crystal meth available, discreet delivery"],
    ["adult", "Adult videos collection, 18+ content"],
    ["stolen_goods", "iPhone with blocked IMEI, no questions asked"],
    ["account_resale", "Steam account for sale with gift card balance"],
    ["off_platform_contact", "Message me on WhatsApp to deal outside the app"],
  ])("flags %s", (category, title) => {
    const r = screenListingText({ title, description: "Good condition." });
    expect(r.flagged).toBe(true);
    expect(r.categories).toContain(category);
  });

  it("sees through leetspeak and separators", () => {
    expect(screenListingText({ title: "Wh@tsApp me for a better price" }).categories).toContain("off_platform_contact");
    expect(screenListingText({ title: "w.h.a.t.s.a.p.p only deals" }).categories).toContain("off_platform_contact");
    expect(screenListingText({ title: "c0unterfeit handbag" }).categories).toContain("counterfeit");
  });

  it("flags phone numbers and emails in the description", () => {
    expect(screenListingText({ title: "Sofa", description: "Call 0300-1234567 for details" }).categories).toContain("off_platform_contact");
    expect(screenListingText({ title: "Sofa", description: "Email seller@example.com" }).categories).toContain("off_platform_contact");
  });

  it("screens spec values too and dedupes categories", () => {
    const r = screenListingText({
      title: "Watch",
      description: "Replica replica replica",
      specs: [{ name: "Note", value: "first copy" }],
    });
    expect(r.categories).toEqual(["counterfeit"]);
  });

  it("normalises accents and punctuation", () => {
    expect(normaliseForScreening("Café — RÉPLICA!")).toBe("cafe replica");
  });
});

describe("digit phrases survive normalisation", () => {
  it("flags 7A quality and 18+ content", () => {
    expect(screenListingText({ title: "Watch 7A quality" }).categories).toContain("counterfeit");
    expect(screenListingText({ title: "18+ content pack" }).categories).toContain("adult");
  });
});

import { describe, expect, it } from "vitest";
import { PAGES } from "@/content/pages";
import { SEO as PAGE_SEO } from "@/content/seo";
import { CATEGORY_TREE } from "@/domain/categories";
import { breadcrumbJsonLd, categoryMetadata, faqJsonLd, listingMetaDescription, organizationJsonLd, pageMetadata, storeJsonLd, truncateMeta } from "@/domain/seo";
import { supportAiEligible } from "@/domain/assistant";

describe("truncateMeta", () => {
  it("leaves short text alone and collapses whitespace", () => {
    expect(truncateMeta("  Hello\n\n world  ")).toBe("Hello world");
    expect(truncateMeta(null)).toBe("");
  });

  it("truncates on a word boundary with an ellipsis", () => {
    const out = truncateMeta("word ".repeat(60).trim(), 50);
    expect(out.length).toBeLessThanOrEqual(50);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
  });
});

describe("listingMetaDescription", () => {
  it("uses a substantial seller description", () => {
    const d = "A well-kept vintage camera with original strap, tested shutter and clean lens, sold with its leather case.";
    expect(listingMetaDescription({ title: "Camera", description: d })).toBe(d);
  });

  it("falls back to a factual template for thin descriptions", () => {
    const out = listingMetaDescription({
      title: "Leather jacket",
      description: "Nice.",
      categoryName: "Fashion",
      storeName: "Retro Store",
      city: "Lahore",
      conditionLabel: "Used",
      bargainEnabled: true,
    });
    expect(out).toContain("Leather jacket (used) on Vintology in Fashion from Retro Store in Lahore.");
    expect(out).toContain("Make an offer");
  });
});

describe("JSON-LD builders", () => {
  it("organisation + website carry only public facts", () => {
    const ld = organizationJsonLd() as { "@graph": Record<string, unknown>[] };
    const [org, site] = ld["@graph"];
    expect(org.name).toBe("Vintology");
    expect(JSON.stringify(org)).toContain("support@vintology.shop");
    expect(org.address).toBeUndefined();
    expect(site["@type"]).toBe("WebSite");
  });

  it("breadcrumb positions are 1-based and absolute", () => {
    const ld = breadcrumbJsonLd([{ name: "Home", path: "/" }, { name: "Fashion", path: "/category/fashion" }]);
    expect(ld.itemListElement.map((i) => i.position)).toEqual([1, 2]);
    expect(ld.itemListElement[1].item).toMatch(/\/category\/fashion$/);
  });

  it("faq and store schema", () => {
    const faq = faqJsonLd([{ h: "Q?", p: ["A."] }]);
    expect(faq.mainEntity[0].acceptedAnswer.text).toBe("A.");
    const store = storeJsonLd({ name: "Retro", slug: "retro", city: "Lahore", ratingAvg: 4.5, ratingCount: 3 });
    expect(store["@type"]).toBe("Store");
    expect(store.aggregateRating?.reviewCount).toBe(3);
    expect(storeJsonLd({ name: "New", slug: "new" }).aggregateRating).toBeUndefined();
  });
});

describe("support AI eligibility", () => {
  it("allows general questions", () => {
    expect(supportAiEligible("Order", "Where is my parcel?", "It has been a week and tracking has not moved.")).toBe(true);
    expect(supportAiEligible("Selling", "How do I list?", "I want to sell a jacket, where do I start?")).toBe(true);
  });

  it("skips sensitive categories and keywords", () => {
    expect(supportAiEligible("Payment", "Card charged", "My card was charged twice")).toBe(false);
    expect(supportAiEligible("Assistant", "Handoff", "General question")).toBe(false);
    expect(supportAiEligible("Other", "Help", "I want a refund for this")).toBe(false);
    expect(supportAiEligible("Account", "Locked out", "Someone hacked my account and changed the password")).toBe(false);
  });
});

describe("page titles and descriptions", () => {
  const all = [...Object.entries(PAGE_SEO).map(([slug, s]) => pageMetadata({ ...s, path: `/${slug}` }))];
  for (const top of CATEGORY_TREE) {
    all.push(categoryMetadata({ ...top, parents: [] }));
    for (const child of top.children ?? []) all.push(categoryMetadata({ ...child, parents: [top] }));
  }

  it("fit in a search result and are all different", () => {
    for (const m of all) {
      expect(String(m.title).length, String(m.title)).toBeLessThanOrEqual(60);
      expect(m.description!.length, m.description!).toBeGreaterThanOrEqual(90);
      expect(m.description!.length, m.description!).toBeLessThanOrEqual(160);
    }
    expect(new Set(all.map((m) => m.title)).size).toBe(all.length);
    expect(new Set(all.map((m) => m.description)).size).toBe(all.length);
  });

  it("covers every content page and always has a share picture", () => {
    expect(Object.keys(PAGE_SEO).sort()).toEqual(Object.keys(PAGES).filter((k) => k !== "about").sort());
    for (const m of all) expect(m.openGraph?.images).toHaveLength(1);
  });

  it("doesn't call services goods, and explains names like For Rent", () => {
    const rent = categoryMetadata({ name: "For Rent", slug: "property-rent", parents: [{ name: "Property", slug: "property" }] });
    expect(rent.title).toBe("For Rent – Property in Pakistan");
    expect(rent.description).toContain("Find property for rent");
    expect(rent.description).not.toContain("pre-loved");
    expect(categoryMetadata({ name: "Tailoring", slug: "tailoring", parents: [{ name: "Services", slug: "services" }] }).description).not.toContain("pre-loved");
  });
});

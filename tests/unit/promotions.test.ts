import { describe, expect, it } from "vitest";
import { canMovePromotion, needsCategory, needsListing, needsStore, OPEN_STATUSES, openKey, PROMOTION_STATUS, promotionEnd, type PromotionStatusKey } from "@/domain/promotions";
import { pakistanDay, toPakistanDay } from "@/lib/pakistan-day";

const ALL = Object.keys(PROMOTION_STATUS) as PromotionStatusKey[];

describe("promotion status rules", () => {
  it("lets a seller do nothing but cancel before paying", () => {
    const moves = ALL.flatMap((from) => ALL.filter((to) => canMovePromotion(from, to, "seller")).map((to) => `${from}>${to}`));
    expect(moves).toEqual(["REQUESTED>CANCELLED", "AWAITING_PAYMENT>CANCELLED"]);
  });
  it("only reaches approval through a verified payment, and only the job starts it", () => {
    expect(ALL.filter((from) => canMovePromotion(from, "APPROVED", "admin"))).toEqual(["PAYMENT_VERIFIED"]);
    expect(ALL.filter((from) => (["admin", "seller"] as const).some((by) => canMovePromotion(from, "ACTIVE", by)))).toEqual([]);
    expect(canMovePromotion("APPROVED", "ACTIVE", "job")).toBe(true);
  });
  it("never leaves a finished status", () => {
    for (const from of ALL.filter((s) => !OPEN_STATUSES.includes(s))) for (const to of ALL) for (const by of ["admin", "seller", "job"] as const) expect(canMovePromotion(from, to, by)).toBe(false);
  });
  it("knows what each placement needs", () => {
    expect([needsListing(["PRODUCT_HOMEPAGE"]), needsStore(["PRODUCT_HOMEPAGE"]), needsCategory(["STORE_CATEGORY"]), needsStore(["STORE_CATEGORY"])]).toEqual([true, false, true, true]);
    expect(openKey("STORE_CATEGORY", "s1", "c1")).not.toBe(openKey("STORE_CATEGORY", "s1", "c2"));
  });
});

describe("dates", () => {
  it("adds whole days", () => expect(promotionEnd(new Date("2027-01-01T10:00:00Z"), 7).toISOString()).toBe("2027-01-08T10:00:00.000Z"));
  it("reads and shows date fields as days in Pakistan", () => {
    expect(pakistanDay("2027-01-01")!.toISOString()).toBe("2026-12-31T19:00:00.000Z");
    expect(toPakistanDay(pakistanDay("2027-01-01")!)).toBe("2027-01-01");
    expect(toPakistanDay(pakistanDay("2027-01-31", "end")!, "end")).toBe("2027-01-31");
    expect(pakistanDay("")).toBeUndefined();
  });
});

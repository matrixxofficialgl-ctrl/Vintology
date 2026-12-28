import { describe, expect, it } from "vitest";
import { gaMeasurementId, isPrivatePath, safeUrl } from "@/domain/analytics";

const own = "https://vintology.shop";

describe("Google Analytics", () => {
  it("runs only on the live shop", () => {
    expect(gaMeasurementId("https://vintology.shop")).toMatch(/^G-/);
    for (const url of ["http://localhost:3000", "https://vintology-staging.example.workers.dev", undefined]) expect(gaMeasurementId(url ?? "")).toBeNull();
  });

  it("knows personal and staff pages from public ones", () => {
    for (const p of ["/account", "/account/orders/1", "/admin", "/seller/orders", "/reset-password", "/verify-email", "/order/1/confirmation", "/checkout", "/sell/new"]) expect(isPrivatePath(p), p).toBe(true);
    for (const p of ["/", "/search", "/seller-centre", "/seller-guidelines", "/sell", "/product/x", "/cookie-policy"]) expect(isPrivatePath(p), p).toBe(false);
  });

  it("never passes on tokens, search words or private addresses", () => {
    expect(safeUrl(`${own}/reset-password?token=abc`, own)).toBe(`${own}/`);
    expect(safeUrl(`${own}/search?q=my+name&utm_source=mail`, own)).toBe(`${own}/search?utm_source=mail`);
    expect(safeUrl("https://www.google.com/search?q=secret", own)).toBe("https://www.google.com/search");
    expect(safeUrl("", own)).toBe("");
  });
});

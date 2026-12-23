import { describe, expect, it } from "vitest";
import { canTransition } from "@/domain/order-state";

describe("dispute transitions", () => {
  it("buyer/seller can dispute after payment and during fulfilment", () => {
    for (const from of ["PAID", "CONFIRMED", "PROCESSING", "READY_TO_SHIP", "SHIPPED", "DELIVERED"] as const) {
      expect(canTransition(from, "DISPUTED", "BUYER")).toBe(true);
      expect(canTransition(from, "DISPUTED", "SELLER")).toBe(true);
    }
  });
  it("no dispute before payment or after refund/cancel; admin/system cannot open", () => {
    expect(canTransition("PENDING_PAYMENT", "DISPUTED", "BUYER")).toBe(false);
    expect(canTransition("REFUNDED", "DISPUTED", "BUYER")).toBe(false);
    expect(canTransition("CANCELLED", "DISPUTED", "BUYER")).toBe(false);
    expect(canTransition("PAID", "DISPUTED", "ADMIN")).toBe(false);
    expect(canTransition("PAID", "DISPUTED", "SYSTEM")).toBe(false);
  });
});

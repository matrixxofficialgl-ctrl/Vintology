import { describe, expect, it } from "vitest";
import { canTransitionWithPayment, paymentAwareTransitions } from "@/domain/order-state";

describe("payment-aware order transitions", () => {
  it("lets a seller confirm an unpaid COD order", () => {
    expect(canTransitionWithPayment("PENDING_PAYMENT", "CONFIRMED", "SELLER", "cod")).toBe(true);
  });

  it("blocks confirming unpaid card/wallet and bank-transfer orders", () => {
    for (const method of ["safepay", "sandbox_card", "bank_transfer"]) {
      expect(canTransitionWithPayment("PENDING_PAYMENT", "CONFIRMED", "SELLER", method)).toBe(false);
      expect(canTransitionWithPayment("PENDING_PAYMENT", "CONFIRMED", "ADMIN", method)).toBe(false);
    }
  });

  it("lets an admin mark only a verified bank transfer as paid", () => {
    expect(canTransitionWithPayment("PENDING_PAYMENT", "PAID", "ADMIN", "bank_transfer")).toBe(true);
    expect(canTransitionWithPayment("PENDING_PAYMENT", "PAID", "ADMIN", "safepay")).toBe(false);
    expect(canTransitionWithPayment("PENDING_PAYMENT", "PAID", "ADMIN", "cod")).toBe(false);
  });

  it("still lets the system confirm hosted-gateway captures", () => {
    expect(canTransitionWithPayment("PENDING_PAYMENT", "PAID", "SYSTEM", "safepay")).toBe(true);
  });

  it("does not restrict transitions after payment", () => {
    expect(paymentAwareTransitions("PAID", "SELLER", "safepay")).toContain("CONFIRMED");
    expect(paymentAwareTransitions("CONFIRMED", "SELLER", "bank_transfer")).toContain("PROCESSING");
  });
});

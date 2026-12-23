import { describe, expect, it } from "vitest";
import { deliveryFeeMinor, freeShippingThresholdMinor } from "@/domain/pricing";

describe("currency-keyed delivery fees", () => {
  it("PKR fees unchanged", () => {
    expect(deliveryFeeMinor("STANDARD", "PKR")).toBe(25_000);
    expect(deliveryFeeMinor("EXPRESS", "PKR")).toBe(60_000);
    expect(freeShippingThresholdMinor("PKR")).toBe(1_000_000);
  });
  it("USD/CAD/GBP carts are not charged PKR numbers", () => {
    expect(deliveryFeeMinor("STANDARD", "USD")).toBe(500);
    expect(deliveryFeeMinor("EXPRESS", "USD")).toBe(1_200);
    expect(deliveryFeeMinor("STANDARD", "CAD")).toBe(700);
    expect(deliveryFeeMinor("STANDARD", "GBP")).toBe(400);
    expect(freeShippingThresholdMinor("USD")).toBe(5_000);
    expect(deliveryFeeMinor("COLLECTION", "USD")).toBe(0);
  });
});

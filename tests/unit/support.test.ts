import { describe, expect, it } from "vitest";
import { isOverdue } from "@/domain/support";

const at = (s: string) => new Date(`${s}Z`);
const open = (since: string) => ({ status: "OPEN", waitingSince: at(since) });

describe("support reply target: one business day", () => {
  it("counts weekday hours", () => {
    expect(isOverdue(open("2026-12-22T10:00"), at("2026-12-23T09:59"))).toBe(false); // Tue → Wed
    expect(isOverdue(open("2026-12-22T10:00"), at("2026-12-23T10:01"))).toBe(true);
  });
  it("skips the weekend", () => {
    expect(isOverdue(open("2026-12-25T18:00"), at("2026-12-28T17:59"))).toBe(false); // Fri → Mon
    expect(isOverdue(open("2026-12-25T18:00"), at("2026-12-28T18:01"))).toBe(true);
  });
  it("only applies while the customer is waiting on us", () => {
    expect(isOverdue({ status: "PENDING", waitingSince: at("2026-01-01T00:00") }, at("2026-12-01T00:00"))).toBe(false);
    expect(isOverdue({ status: "OPEN", waitingSince: null })).toBe(false);
  });
});

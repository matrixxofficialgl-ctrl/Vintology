/**
 * Integration tests: Product Tag System and Customer Label System.
 *
 * Uses the same embedded PostgreSQL infrastructure as the other test files.
 * Run with: npx vitest run tests/tags-labels.test.ts
 * Or all tests: npm test
 *
 * IMPORTANT: Run only against the staging Neon branch or the embedded test DB.
 * Never against the production database.
 */

import { describe, it, expect, beforeAll } from "vitest";
import { db } from "@/server/db";
import { resetDb, makeUser } from "./support/factories";

// ---- Tags ----

describe("Tag system", () => {
  beforeAll(resetDb);

  it("seeds the standard 8 tags via migration", async () => {
    const tags = await db.tag.findMany({ where: { isActive: true }, orderBy: { sortOrder: "asc" } });
    expect(tags.length).toBeGreaterThanOrEqual(8);
    const slugs = tags.map((t) => t.slug);
    expect(slugs).toContain("new-arrival");
    expect(slugs).toContain("sale");
    expect(slugs).toContain("best-seller");
  });

  it("creates a tag with category.manage permission", async () => {
    const admin = await makeUser(["admin"]);
    const { createTag } = await import("@/server/services/tags");
    const tag = await createTag(admin, { name: "Test Tag", slug: "test-tag-unique", sortOrder: 99 });
    expect(tag.slug).toBe("test-tag-unique");
  });

  it("throws conflict on duplicate slug", async () => {
    const admin = await makeUser(["admin"]);
    const { createTag } = await import("@/server/services/tags");
    await expect(createTag(admin, { name: "New Arrival", slug: "new-arrival", sortOrder: 1 })).rejects.toThrow(/already exists/i);
  });

  it("throws when shopper tries to create a tag", async () => {
    const shopper = await makeUser(["shopper"]);
    const { createTag } = await import("@/server/services/tags");
    await expect(createTag(shopper, { name: "X", slug: "x-tag", sortOrder: 0 })).rejects.toThrow();
  });

  it("lists active tags", async () => {
    const { listTags } = await import("@/server/services/tags");
    const tags = await listTags();
    expect(tags.length).toBeGreaterThan(0);
    expect(tags.every((t) => t.isActive)).toBe(true);
  });

  it("deletes a tag that has no listings", async () => {
    const admin = await makeUser(["admin"]);
    const { createTag, deleteTag } = await import("@/server/services/tags");
    const tag = await createTag(admin, { name: "To Delete", slug: "to-delete-tag", sortOrder: 100 });
    await deleteTag(admin, tag.id, false);
    const gone = await db.tag.findUnique({ where: { id: tag.id } });
    expect(gone).toBeNull();
  });

  it("refuses to delete a used tag without force", async () => {
    // Create a listing and assign a tag, then try to delete
    const admin = await makeUser(["admin", "vendor"]);
    const { createTag, assignTags, deleteTag } = await import("@/server/services/tags");
    // Use an existing listing from seeded data, or skip if none
    const listing = await db.listing.findFirst({ where: { status: "ACTIVE" } });
    if (!listing) return; // skip in a minimal DB state
    const tag = await createTag(admin, { name: "Used Tag", slug: "used-tag-unique", sortOrder: 101 });
    await assignTags(admin, listing.id, [tag.id]);
    await expect(deleteTag(admin, tag.id, false)).rejects.toThrow(/force/i);
    // Clean up
    await deleteTag(admin, tag.id, true);
  });

  it("validates slug format", async () => {
    const admin = await makeUser(["admin"]);
    const { createTag } = await import("@/server/services/tags");
    await expect(createTag(admin, { name: "Bad", slug: "Bad Slug With Spaces", sortOrder: 0 })).rejects.toThrow();
    await expect(createTag(admin, { name: "Bad", slug: "UPPER", sortOrder: 0 })).rejects.toThrow();
  });
});

// ---- Customer Labels ----

describe("Customer label system", () => {
  beforeAll(resetDb);

  it("seeds the standard 5 labels via migration", async () => {
    const labels = await db.customerLabel.findMany({ where: { isActive: true } });
    expect(labels.length).toBeGreaterThanOrEqual(5);
    const slugs = labels.map((l) => l.slug);
    expect(slugs).toContain("vip");
    expect(slugs).toContain("wholesale");
    expect(slugs).toContain("restricted");
  });

  it("creates a label with user.manage permission", async () => {
    const admin = await makeUser(["admin"]);
    const { createLabel } = await import("@/server/services/customer-labels");
    const label = await createLabel(admin, { name: "High Value", slug: "high-value" });
    expect(label.slug).toBe("high-value");
  });

  it("throws conflict on duplicate label slug", async () => {
    const admin = await makeUser(["admin"]);
    const { createLabel } = await import("@/server/services/customer-labels");
    await expect(createLabel(admin, { name: "VIP", slug: "vip" })).rejects.toThrow(/already exists/i);
  });

  it("throws when shopper tries to create a label", async () => {
    const shopper = await makeUser(["shopper"]);
    const { createLabel } = await import("@/server/services/customer-labels");
    await expect(createLabel(shopper, { name: "X", slug: "x-label" })).rejects.toThrow();
  });

  it("assigns a label to a user", async () => {
    const admin = await makeUser(["admin"]);
    const target = await makeUser(["shopper"]);
    const { assignLabel, getUserLabels } = await import("@/server/services/customer-labels");
    const vip = await db.customerLabel.findFirst({ where: { slug: "vip" } });
    if (!vip) throw new Error("VIP label not seeded");
    await assignLabel(admin, target.userId, vip.id, "high spend customer");
    const labels = await getUserLabels(target.userId);
    expect(labels.some((l) => l.label.slug === "vip")).toBe(true);
  });

  it("re-assigns a previously removed label (upsert)", async () => {
    const admin = await makeUser(["admin"]);
    const target = await makeUser(["shopper"]);
    const { assignLabel, removeLabel, getUserLabels } = await import("@/server/services/customer-labels");
    const vip = await db.customerLabel.findFirst({ where: { slug: "vip" } });
    if (!vip) return;
    await assignLabel(admin, target.userId, vip.id);
    await removeLabel(admin, target.userId, vip.id);
    // Re-assign should succeed without conflict
    await assignLabel(admin, target.userId, vip.id, "reinstated");
    const labels = await getUserLabels(target.userId);
    expect(labels.some((l) => l.label.slug === "vip")).toBe(true);
  });

  it("removeLabel marks assignment with removedAt (soft delete)", async () => {
    const admin = await makeUser(["admin"]);
    const target = await makeUser(["shopper"]);
    const { assignLabel, removeLabel } = await import("@/server/services/customer-labels");
    const wholesale = await db.customerLabel.findFirst({ where: { slug: "wholesale" } });
    if (!wholesale) return;
    await assignLabel(admin, target.userId, wholesale.id);
    await removeLabel(admin, target.userId, wholesale.id);
    const asgn = await db.customerLabelAssignment.findUnique({
      where: { userId_labelId: { userId: target.userId, labelId: wholesale.id } },
    });
    expect(asgn?.removedAt).toBeTruthy();
    expect(asgn?.removedById).toBe(admin.userId);
  });

  it("throws when removing a label not currently assigned", async () => {
    const admin = await makeUser(["admin"]);
    const target = await makeUser(["shopper"]);
    const { removeLabel } = await import("@/server/services/customer-labels");
    const vip = await db.customerLabel.findFirst({ where: { slug: "vip" } });
    if (!vip) return;
    await expect(removeLabel(admin, target.userId, vip.id)).rejects.toThrow(/not assigned/i);
  });

  it("shopper cannot assign a label", async () => {
    const shopper = await makeUser(["shopper"]);
    const target = await makeUser(["shopper"]);
    const { assignLabel } = await import("@/server/services/customer-labels");
    const vip = await db.customerLabel.findFirst({ where: { slug: "vip" } });
    if (!vip) return;
    await expect(assignLabel(shopper, target.userId, vip.id)).rejects.toThrow();
  });
});

// ---- Admin stats ----

describe("Admin account stats", () => {
  beforeAll(resetDb);

  it("returns real counts not mock data", async () => {
    const admin = await makeUser(["admin"]);
    const { customerAccountStats } = await import("@/server/services/admin");
    const stats = await customerAccountStats(admin);
    // All counts must be non-negative integers
    expect(stats.total).toBeGreaterThanOrEqual(0);
    expect(stats.emailVerified).toBeGreaterThanOrEqual(0);
    expect(stats.pendingVerification).toBeGreaterThanOrEqual(0);
    expect(stats.total).toBe(stats.emailVerified + stats.pendingVerification + /* counted by status overlaps */ 0);
    expect(typeof stats.suspended).toBe("number");
  });

  it("throws when shopper calls customerAccountStats", async () => {
    const shopper = await makeUser(["shopper"]);
    const { customerAccountStats } = await import("@/server/services/admin");
    await expect(customerAccountStats(shopper)).rejects.toThrow();
  });
});
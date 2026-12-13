import { beforeEach, describe, expect, it } from "vitest";
import { db } from "@/server/db";
import { loadActor } from "@/server/auth/actor";
import { createRole, deleteRole, resetRole, setStaffRole, staffOverview, updateRole } from "@/server/services/staff";
import { adminBrands, deleteBrand, mergeBrands, saveBrand, setBrandActive } from "@/server/services/brands";
import { createListing, updateListing } from "@/server/services/listings";
import { setUserRole } from "@/server/services/admin";
import { listingInput } from "@/schemas/listing";
import { PERMISSION_GROUPS, ROLES, STAFF_PERMISSION_KEYS } from "@/domain/permissions";
import { cat, makeListing, makeUser, makeVendor, resetDb } from "../support/factories";

beforeEach(async () => {
  await resetDb();
});

const reload = async (userId: string) => (await loadActor(userId))!;

describe("roles come from the database", () => {
  it("editing a built-in staff role changes what its holders can do on their next request", async () => {
    const root = await makeUser(["super_admin"]);
    const mod = await makeUser(["moderator"]);
    expect(mod.permissions.has("listing.moderate")).toBe(true);
    await updateRole(root, "moderator", { name: "Moderator", permissions: ["admin.dashboard", "review.moderate"] });
    const after = await reload(mod.userId);
    expect(after.permissions.has("listing.moderate")).toBe(false);
    expect([...after.permissions].sort()).toEqual(["admin.dashboard", "review.moderate"]);
    await resetRole(root, "moderator");
    expect([...(await reload(mod.userId)).permissions].sort()).toEqual([...ROLES.moderator.permissions].sort());
  });

  it("Super Admin always has every permission, even if its rows are removed", async () => {
    const root = await makeUser(["super_admin"]);
    const role = await db.role.findUniqueOrThrow({ where: { key: "super_admin" } });
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    const a = await reload(root.userId);
    expect(a.permissions.has("role.manage")).toBe(true);
    expect(a.permissions.size).toBe(ROLES.super_admin.permissions.length);
  });

  it("refuses unsafe edits", async () => {
    const root = await makeUser(["super_admin"]);
    await expect(updateRole(root, "admin", { name: "Admin", permissions: ["role.manage", "finance.view"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateRole(root, "support", { name: "Support", permissions: ["listing.manage_own"] })).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateRole(root, "support", { name: "Support", permissions: [] })).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateRole(root, "support", { name: "Support", permissions: ["made.up"] })).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateRole(root, "super_admin", { name: "Super Admin", permissions: ["finance.view"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(updateRole(root, "shopper", { name: "Shopper", permissions: ["finance.view"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(deleteRole(root, "support")).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("only role managers can see or change roles", async () => {
    const admin = await makeUser(["admin"]); // everything except role.manage
    await expect(staffOverview(admin)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(createRole(admin, { name: "Sneaky", permissions: ["finance.view"] })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setStaffRole(admin, { userId: (await makeUser()).userId }, "admin", true)).rejects.toMatchObject({ code: "FORBIDDEN" });
  });
});

describe("custom staff roles", () => {
  it("can be created, granted by email, and deleted only once unused", async () => {
    const root = await makeUser(["super_admin"]);
    const person = await makeUser(["shopper"], "Finance Helper");
    const role = await createRole(root, { name: "Finance assistant", description: "Reads finance", permissions: ["admin.dashboard", "finance.view"] });
    expect(role).toMatchObject({ key: "custom_finance_assistant", isStaff: true, isSystem: false });
    await expect(createRole(root, { name: "finance ASSISTANT", permissions: ["finance.view"] })).rejects.toMatchObject({ code: "CONFLICT" });

    await setStaffRole(root, { email: person.email.toUpperCase() }, role.key, true);
    const a = await reload(person.userId);
    expect(a.isStaff).toBe(true);
    expect(a.permissions.has("finance.view")).toBe(true);
    expect(a.permissions.has("payout.approve")).toBe(false);
    expect(a.permissions.has("order.place")).toBe(true); // still a shopper

    await expect(deleteRole(root, role.key)).rejects.toMatchObject({ code: "CONFLICT" });
    await setStaffRole(root, { userId: person.userId }, role.key, false);
    expect((await reload(person.userId)).isStaff).toBe(false);
    await deleteRole(root, role.key);
    expect(await db.role.findUnique({ where: { key: role.key } })).toBeNull();

    const actions = (await db.auditLog.findMany({ where: { actorId: root.userId }, orderBy: { createdAt: "asc" } })).map((l) => l.action);
    expect(actions).toEqual(["role.create", "role.grant", "role.revoke", "role.delete"]);
  });
});

describe("staff assignments", () => {
  it("blocks self-changes, marketplace roles, unverified and suspended accounts", async () => {
    const root = await makeUser(["super_admin"]);
    const other = await makeUser();
    await expect(setStaffRole(root, { userId: root.userId }, "super_admin", false)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setStaffRole(root, { userId: root.userId }, "moderator", true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(setStaffRole(root, { userId: other.userId }, "vendor", true)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await db.user.update({ where: { id: other.userId }, data: { emailVerifiedAt: null } });
    await expect(setStaffRole(root, { userId: other.userId }, "support", true)).rejects.toMatchObject({ code: "INVALID" });
    await db.user.update({ where: { id: other.userId }, data: { emailVerifiedAt: new Date(), status: "SUSPENDED" } });
    await expect(setStaffRole(root, { userId: other.userId }, "support", true)).rejects.toMatchObject({ code: "INVALID" });
    await expect(setStaffRole(root, { email: "nobody@test.local" }, "support", true)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("Super Admins can manage each other, and the Users page uses the same rules", async () => {
    const a = await makeUser(["super_admin"]);
    const b = await makeUser(["super_admin"]);
    await setStaffRole(a, { userId: b.userId }, "super_admin", false);
    expect((await reload(b.userId)).roles).not.toContain("super_admin");
    await expect(setUserRole(a, a.userId, "super_admin", false)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await setUserRole(a, b.userId, "support", true);
    expect((await reload(b.userId)).permissions.has("support.handle")).toBe(true);
  });

  it("the overview lists staff and marks what can be edited", async () => {
    const root = await makeUser(["super_admin"]);
    await makeUser(["support"], "Sam Support");
    const o = await staffOverview(root);
    expect(o.staff.map((s) => s.name).sort()).toEqual(["Sam Support", "Test User"]);
    const by = (k: string) => o.roles.find((r) => r.key === k)!;
    expect(by("super_admin")).toMatchObject({ editable: false, deletable: false });
    expect(by("shopper")).toMatchObject({ editable: false, deletable: false });
    expect(by("support")).toMatchObject({ editable: true, deletable: false });
    expect(o.grantable).not.toContain("role.manage");
  });

  it("the editor's groups cover every staff permission exactly once", () => {
    const grouped = PERMISSION_GROUPS.flatMap((g) => g.keys);
    expect(new Set(grouped).size).toBe(grouped.length);
    expect([...grouped].sort()).toEqual([...STAFF_PERMISSION_KEYS].sort());
  });
});

describe("brands", () => {
  const input = (brandId: string | null) =>
    listingInput.parse({
      kind: "PRODUCT", title: "Brand new headphones", description: "Wireless noise-cancelling headphones, sealed box.", categoryId: cat("audio"),
      price: "15000", deliveryOptions: ["DELIVERY"], images: ["/demo/x.svg"], variants: [{ sku: "HP-1", stock: 3 }], brandId, submit: true,
    });

  it("creates brands with unique names and URL names", async () => {
    const root = await makeUser(["super_admin"]);
    const b = await saveBrand(root, null, { name: "Sony Audio" });
    expect(b.slug).toBe("sony-audio");
    await expect(saveBrand(root, null, { name: "sony audio" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(saveBrand(root, null, { name: "Other", slug: "Sony Audio" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(saveBrand(root, null, { name: "!!" })).rejects.toMatchObject({ code: "INVALID" });
    await expect(saveBrand(await makeUser(["moderator"]), null, { name: "Nope" })).rejects.toMatchObject({ code: "FORBIDDEN" });
  });

  it("sellers can only pick active brands, but keep an existing one that was deactivated", async () => {
    const root = await makeUser(["super_admin"]);
    const v = await makeVendor();
    const brand = await saveBrand(root, null, { name: "Acme" });
    const listing = await createListing(v.actor, v.vendor.id, input(brand.id));
    expect(listing.brandId).toBe(brand.id);

    await setBrandActive(root, brand.id, false);
    await expect(createListing(v.actor, v.vendor.id, input(brand.id))).rejects.toMatchObject({ code: "INVALID" });
    await expect(createListing(v.actor, v.vendor.id, input("not-a-brand"))).rejects.toMatchObject({ code: "INVALID" });
    await expect(updateListing(v.actor, listing.id, input(brand.id))).resolves.toMatchObject({ brandId: brand.id });
  });

  it("deletes unused brands only, and merges duplicates", async () => {
    const root = await makeUser(["super_admin"]);
    const v = await makeVendor();
    const keep = await saveBrand(root, null, { name: "Samsung" });
    const dup = await saveBrand(root, null, { name: "Samsung Electronics" });
    const unused = await saveBrand(root, null, { name: "Unused" });
    const { listing } = await makeListing(v.vendor.id);
    await db.listing.update({ where: { id: listing.id }, data: { brandId: dup.id } });

    await expect(deleteBrand(root, dup.id)).rejects.toMatchObject({ code: "CONFLICT" });
    await deleteBrand(root, unused.id);
    expect(await mergeBrands(root, dup.id, keep.id)).toBe(1);
    expect((await db.listing.findUniqueOrThrow({ where: { id: listing.id } })).brandId).toBe(keep.id);
    expect(await db.brand.findUnique({ where: { id: dup.id } })).toBeNull();
    await expect(mergeBrands(root, keep.id, keep.id)).rejects.toMatchObject({ code: "INVALID" });

    const list = await adminBrands(root);
    expect(list.map((b) => [b.name, b._count.listings])).toEqual([["Samsung", 1]]);
    expect(await db.auditLog.count({ where: { action: { in: ["brand.create", "brand.delete", "brand.merge"] } } })).toBe(5);
  });
});

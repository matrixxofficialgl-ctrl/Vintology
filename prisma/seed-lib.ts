import type { PrismaClient } from "../src/generated/prisma/client";
import { PERMISSIONS, ROLES, type RoleKey } from "../src/domain/permissions";
import { CATEGORY_TREE } from "../src/domain/categories";
export { CATEGORY_TREE };

/** Idempotently syncs roles and permissions from the code-defined matrix. */
export async function seedRbac(db: PrismaClient) {
  for (const [key, label] of Object.entries(PERMISSIONS)) {
    await db.permission.upsert({ where: { key }, create: { key, label }, update: { label } });
  }
  const perms = await db.permission.findMany();
  for (const [key, def] of Object.entries(ROLES) as [RoleKey, (typeof ROLES)[RoleKey]][]) {
    const role = await db.role.upsert({ where: { key }, create: { key, name: def.name, isStaff: def.isStaff }, update: { name: def.name, isStaff: def.isStaff } });
    await db.rolePermission.deleteMany({ where: { roleId: role.id } });
    await db.rolePermission.createMany({
      data: def.permissions.map((p) => ({ roleId: role.id, permissionId: perms.find((x) => x.key === p)!.id })),
    });
  }
}

export async function seedCategories(db: PrismaClient) {
  const ids: Record<string, string> = {};
  let i = 0;
  for (const top of CATEGORY_TREE) {
    const c = await db.category.upsert({ where: { slug: top.slug }, create: { name: top.name, slug: top.slug, icon: top.icon, depth: 0, sortOrder: i++ }, update: {} });
    ids[top.slug] = c.id;
    let j = 0;
    for (const sub of top.children ?? []) {
      const s = await db.category.upsert({ where: { slug: sub.slug }, create: { name: sub.name, slug: sub.slug, parentId: c.id, depth: 1, sortOrder: j++ }, update: {} });
      ids[sub.slug] = s.id;
      let k = 0;
      for (const child of sub.children ?? []) {
        const cc = await db.category.upsert({ where: { slug: child.slug }, create: { name: child.name, slug: child.slug, parentId: s.id, depth: 2, sortOrder: k++ }, update: {} });
        ids[child.slug] = cc.id;
      }
    }
  }
  return ids;
}

export async function seedPlatformDefaults(db: PrismaClient) {
  const global = await db.commissionRule.findFirst({ where: { scope: "GLOBAL" } });
  if (!global) await db.commissionRule.create({ data: { scope: "GLOBAL", type: "PERCENT", percent: "8.000", fixed: "0" } });
  const svc = await db.commissionRule.findFirst({ where: { scope: "SERVICE" } });
  if (!svc) await db.commissionRule.create({ data: { scope: "SERVICE", type: "PERCENT_PLUS_FIXED", percent: "10.000", fixed: "100.00" } });
  const defaults: Record<string, unknown> = { "moderation.autoApproveVerified": true, "bargain.checkoutWindowHours": 48 };
  for (const [key, value] of Object.entries(defaults)) {
    await db.platformSetting.upsert({ where: { key }, create: { key, value: value as never }, update: {} });
  }
  await db.vendorPlan.upsert({ where: { key: "starter" }, create: { key: "starter", name: "Starter", monthlyPrice: "0", features: { listings: 50 } }, update: {} });
  await db.vendorPlan.upsert({ where: { key: "pro" }, create: { key: "pro", name: "Pro Seller", monthlyPrice: "2999", features: { listings: 1000, promotedStore: true } }, update: {} });
}

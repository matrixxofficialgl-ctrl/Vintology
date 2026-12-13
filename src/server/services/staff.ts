import "server-only";
import { z } from "zod";
import { db } from "@/server/db";
import { requirePermission, type Actor } from "@/server/auth/actor";
import { conflict, forbidden, invalid, notFound } from "@/server/errors";
import { PERMISSIONS, RESERVED_PERMISSIONS, ROLES, STAFF_PERMISSION_KEYS, type PermissionKey, type RoleKey } from "@/domain/permissions";
import { slugify } from "@/lib/slug";
import { audit } from "./audit";

/**
 * Staff & roles administration (permission `role.manage`, Super Admin by default).
 *
 * Safety rules, all enforced here:
 *  - Super Admin always has every permission (see loadActor) and can't be edited.
 *  - Buyer and seller roles are read-only: they come with marketplace onboarding.
 *  - Staff roles may only hold staff permissions, and never `role.manage`.
 *  - Nobody can change their own roles; only a Super Admin can grant or remove
 *    Super Admin; the last active Super Admin can't be removed.
 *  - Built-in roles can be reset but not deleted; custom roles can be deleted
 *    only when nobody holds them. Everything is audited.
 */

const SUPER = "super_admin";
const GRANTABLE_PERMISSIONS = STAFF_PERMISSION_KEYS.filter((p) => !RESERVED_PERMISSIONS.includes(p));

type RoleRow = { key: string; isStaff: boolean; isSystem: boolean };
export const isEditableRole = (r: RoleRow) => r.isStaff && r.key !== SUPER;

function cleanPermissions(keys: unknown[]): PermissionKey[] {
  const set = new Set<PermissionKey>();
  for (const k of keys) {
    if (typeof k !== "string" || !(k in PERMISSIONS)) throw invalid("Unknown permission.");
    if (RESERVED_PERMISSIONS.includes(k as PermissionKey)) throw forbidden("Role management is reserved for Super Admin.");
    if (!STAFF_PERMISSION_KEYS.includes(k as PermissionKey)) throw invalid("Staff roles can only hold staff permissions.");
    set.add(k as PermissionKey);
  }
  if (set.size === 0) throw invalid("Choose at least one permission.");
  return [...set];
}

// ------------------------------------------------------------------ read

export async function staffOverview(actor: Actor) {
  requirePermission(actor, "role.manage");
  const [roles, staff] = await Promise.all([
    db.role.findMany({
      orderBy: [{ isSystem: "desc" }, { isStaff: "asc" }, { createdAt: "asc" }],
      select: { id: true, key: true, name: true, description: true, isStaff: true, isSystem: true, permissions: { select: { permission: { select: { key: true } } } }, _count: { select: { users: true } } },
    }),
    db.user.findMany({
      where: { deletedAt: null, roles: { some: { role: { isStaff: true } } } },
      orderBy: { name: "asc" },
      take: 500,
      select: { id: true, name: true, email: true, status: true, roles: { where: { role: { isStaff: true } }, select: { grantedAt: true, role: { select: { key: true, name: true } } } } },
    }),
  ]);
  return {
    roles: roles.map((r) => ({
      ...r,
      permissions: r.key === SUPER ? (Object.keys(PERMISSIONS) as PermissionKey[]) : r.permissions.map((p) => p.permission.key as PermissionKey),
      editable: isEditableRole(r),
      deletable: !r.isSystem && r._count.users === 0,
      defaults: r.isSystem && r.key in ROLES ? ROLES[r.key as RoleKey].permissions : null,
    })),
    staff,
    grantable: GRANTABLE_PERMISSIONS,
  };
}

// ------------------------------------------------------------------ roles

async function replacePermissions(tx: Parameters<Parameters<typeof db.$transaction>[0]>[0], roleId: string, keys: PermissionKey[]) {
  const perms = await tx.permission.findMany({ where: { key: { in: keys } }, select: { id: true } });
  if (perms.length !== keys.length) throw invalid("Unknown permission.");
  await tx.rolePermission.deleteMany({ where: { roleId } });
  await tx.rolePermission.createMany({ data: perms.map((p) => ({ roleId, permissionId: p.id })) });
}

const roleInput = z.object({
  name: z.string().trim().min(3, "Use at least 3 characters.").max(40),
  description: z.string().trim().max(200).optional().nullable(),
  permissions: z.array(z.unknown()).max(64),
});

export async function createRole(actor: Actor, input: unknown) {
  requirePermission(actor, "role.manage");
  const d = roleInput.parse(input);
  const permissions = cleanPermissions(d.permissions);
  const key = `custom_${slugify(d.name, 30).replace(/-/g, "_")}`;
  if (key === "custom_") throw invalid("Use letters or numbers in the name.");
  return db.$transaction(async (tx) => {
    if (await tx.role.findFirst({ where: { OR: [{ key }, { name: { equals: d.name, mode: "insensitive" } }] } })) throw conflict("A role with that name already exists.");
    const role = await tx.role.create({ data: { key, name: d.name, description: d.description || null, isStaff: true, isSystem: false } });
    await replacePermissions(tx, role.id, permissions);
    await audit(tx, { actorId: actor.userId, action: "role.create", entityType: "role", entityId: key, after: { name: d.name, permissions } });
    return role;
  });
}

export async function updateRole(actor: Actor, key: string, input: unknown) {
  requirePermission(actor, "role.manage");
  const d = roleInput.parse(input);
  const permissions = cleanPermissions(d.permissions);
  return db.$transaction(async (tx) => {
    const role = await tx.role.findUnique({ where: { key }, include: { permissions: { include: { permission: true } } } });
    if (!role) throw notFound("Role");
    if (!isEditableRole(role)) throw forbidden(role.key === SUPER ? "Super Admin always has every permission." : "Buyer and seller roles can't be edited.");
    if (d.name !== role.name && (await tx.role.findFirst({ where: { name: { equals: d.name, mode: "insensitive" }, NOT: { id: role.id } } }))) throw conflict("A role with that name already exists.");
    // built-in role names stay recognisable; only custom roles are renamed
    await tx.role.update({ where: { id: role.id }, data: { name: role.isSystem ? role.name : d.name, description: d.description || null } });
    await replacePermissions(tx, role.id, permissions);
    await audit(tx, { actorId: actor.userId, action: "role.update", entityType: "role", entityId: key, before: { permissions: role.permissions.map((p) => p.permission.key).sort() }, after: { permissions: [...permissions].sort() } });
  });
}

export async function resetRole(actor: Actor, key: string) {
  requirePermission(actor, "role.manage");
  const defaults = ROLES[key as RoleKey];
  if (!defaults) throw invalid("Only built-in roles have defaults.");
  return db.$transaction(async (tx) => {
    const role = await tx.role.findUnique({ where: { key } });
    if (!role) throw notFound("Role");
    if (!isEditableRole(role)) throw forbidden("This role can't be edited.");
    await replacePermissions(tx, role.id, defaults.permissions);
    await audit(tx, { actorId: actor.userId, action: "role.reset", entityType: "role", entityId: key, after: { permissions: defaults.permissions } });
  });
}

export async function deleteRole(actor: Actor, key: string) {
  requirePermission(actor, "role.manage");
  return db.$transaction(async (tx) => {
    const role = await tx.role.findUnique({ where: { key }, include: { _count: { select: { users: true } } } });
    if (!role) throw notFound("Role");
    if (role.isSystem) throw forbidden("Built-in roles can't be deleted.");
    if (role._count.users > 0) throw conflict("Remove this role from everyone who holds it first.");
    await tx.role.delete({ where: { id: role.id } });
    await audit(tx, { actorId: actor.userId, action: "role.delete", entityType: "role", entityId: key, before: { name: role.name } });
  });
}

// ------------------------------------------------------------------ assignments

/** Grants or removes a staff role. The target is found by user id or email. */
export async function setStaffRole(actor: Actor, target: { userId?: string; email?: string }, key: string, grant: boolean) {
  requirePermission(actor, "role.manage");
  return db.$transaction(async (tx) => {
    const user = target.userId
      ? await tx.user.findUnique({ where: { id: target.userId } })
      : target.email
        ? await tx.user.findFirst({ where: { email: { equals: target.email.trim(), mode: "insensitive" } } })
        : null;
    if (!user || user.deletedAt) throw notFound("User");
    if (user.id === actor.userId) throw forbidden("You can't change your own roles. Ask another Super Admin.");
    const role = await tx.role.findUnique({ where: { key } });
    if (!role) throw notFound("Role");
    if (!role.isStaff) throw forbidden("Buyer and seller roles come from registration and store onboarding.");
    if (role.key === SUPER && !actor.roles.includes(SUPER)) throw forbidden("Only a Super Admin can grant or remove Super Admin.");
    const holders = await tx.userRole.findMany({ where: { userId: user.id }, select: { role: { select: { key: true } } } });
    if (!actor.roles.includes(SUPER) && holders.some((h) => h.role.key === SUPER)) throw forbidden("Only a Super Admin can change another Super Admin.");

    if (grant) {
      if (user.status !== "ACTIVE") throw invalid("This account is suspended. Restore it first.");
      if (!user.emailVerifiedAt) throw invalid("Staff accounts need a verified email address.");
      await tx.userRole.upsert({ where: { userId_roleId: { userId: user.id, roleId: role.id } }, create: { userId: user.id, roleId: role.id, grantedBy: actor.userId }, update: {} });
    } else {
      if (role.key === SUPER) {
        // lock the super-admin rows so two concurrent removals can't both pass
        const supers = await tx.$queryRaw<{ userId: string }[]>`
          SELECT ur."userId" FROM user_roles ur JOIN users u ON u.id = ur."userId"
          WHERE ur."roleId" = ${role.id} AND u.status = 'ACTIVE' AND u."deletedAt" IS NULL
          FOR UPDATE OF ur`;
        if (supers.filter((s) => s.userId !== user.id).length === 0) throw forbidden("There must always be at least one active Super Admin.");
      }
      await tx.userRole.deleteMany({ where: { userId: user.id, roleId: role.id } });
    }
    await audit(tx, { actorId: actor.userId, action: grant ? "role.grant" : "role.revoke", entityType: "user", entityId: user.id, after: { role: key } });
    return { userId: user.id };
  });
}

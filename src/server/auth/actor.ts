import "server-only";
import { db } from "@/server/db";
import { forbidden, unauthenticated } from "@/server/errors";
import { permissionsForRoles, type PermissionKey, type RoleKey } from "@/domain/permissions";

/**
 * The authenticated principal passed into every service call. Services never
 * read cookies themselves — they receive an Actor, which keeps authorisation
 * explicit and testable.
 */
export interface Actor {
  userId: string;
  name: string;
  email: string;
  emailVerified: boolean;
  roles: RoleKey[];
  permissions: Set<PermissionKey>;
  /** vendors this user can act for (owner/manager/staff) */
  vendorIds: string[];
  isStaff: boolean;
}

const STAFF_ROLES: RoleKey[] = ["moderator", "admin", "super_admin"];

export async function loadActor(userId: string): Promise<Actor | null> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      name: true,
      email: true,
      status: true,
      deletedAt: true,
      emailVerifiedAt: true,
      roles: { select: { role: { select: { key: true } } } },
      vendorMemberships: { select: { vendorId: true } },
    },
  });
  if (!user || user.status !== "ACTIVE" || user.deletedAt) return null;
  const roles = user.roles.map((r) => r.role.key as RoleKey);
  return {
    userId: user.id,
    name: user.name,
    email: user.email,
    emailVerified: !!user.emailVerifiedAt,
    roles,
    permissions: permissionsForRoles(roles),
    vendorIds: user.vendorMemberships.map((m) => m.vendorId),
    isStaff: roles.some((r) => STAFF_ROLES.includes(r)),
  };
}

export function can(actor: Actor | null | undefined, permission: PermissionKey): boolean {
  return !!actor && actor.permissions.has(permission);
}

export function requireActor(actor: Actor | null | undefined): Actor {
  if (!actor) throw unauthenticated();
  return actor;
}

export function requirePermission(actor: Actor | null | undefined, permission: PermissionKey): Actor {
  const a = requireActor(actor);
  if (!a.permissions.has(permission)) throw forbidden();
  return a;
}

/** Vendor-data isolation: the actor must be a member of the vendor (staff bypass only with the given permission). */
export function assertVendorMember(actor: Actor, vendorId: string, staffPermission?: PermissionKey) {
  if (actor.vendorIds.includes(vendorId)) return;
  if (staffPermission && actor.permissions.has(staffPermission)) return;
  throw forbidden("You can only access your own store's records.");
}

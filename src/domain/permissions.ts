/**
 * Role-based access control matrix. Seeded into roles/permissions tables and
 * enforced server-side by `requirePermission` (src/server/auth/rbac.ts).
 * Ownership checks (vendor A vs vendor B, buyer A vs buyer B) are enforced in
 * the service layer in addition to these coarse permissions.
 */

export const PERMISSIONS = {
  // buyer
  "order.place": "Place orders",
  "offer.make": "Make offers on listings",
  "review.write": "Write reviews for purchases",
  "message.send": "Send marketplace messages",
  // selling
  "listing.manage_own": "Create and manage own listings",
  "classified.post": "Post classified listings",
  "service.manage_own": "Create and manage own services",
  "vendor.orders": "Manage own vendor orders",
  "vendor.offers": "Respond to offers on own listings",
  "vendor.payouts": "Request payouts",
  "vendor.coupons": "Manage own coupons",
  // staff
  "admin.dashboard": "View admin dashboard",
  "listing.moderate": "Approve/reject/suspend listings",
  "review.moderate": "Moderate reviews",
  "report.handle": "Handle user reports",
  "user.manage": "Suspend/restore users",
  "vendor.approve": "Approve/suspend vendors",
  "vendor.verify": "View verification documents and verify vendors",
  "order.manage_all": "Manage any order",
  "dispute.resolve": "Resolve disputes",
  "refund.decide": "Approve/reject refunds",
  "payout.approve": "Approve and mark payouts paid",
  "finance.view": "View platform finance",
  "commission.configure": "Configure commission rules",
  "category.manage": "Manage categories and brands",
  "marketing.manage": "Manage promotions, banners, coupons",
  "settings.manage": "Manage platform settings",
  "reputation.manage": "Recalculate, adjust and configure trust & reputation",
  "role.manage": "Assign roles and permissions",
  "audit.view": "View audit logs",
  "support.handle": "Handle support tickets",
} as const;

export type PermissionKey = keyof typeof PERMISSIONS;

export const ROLE_KEYS = [
  "shopper",
  "individual_seller",
  "vendor",
  "service_provider",
  "support",
  "moderator",
  "admin",
  "super_admin",
] as const;
export type RoleKey = (typeof ROLE_KEYS)[number];

const BUYER: PermissionKey[] = ["order.place", "offer.make", "review.write", "message.send"];
const SELLER_CORE: PermissionKey[] = ["vendor.orders", "vendor.offers", "vendor.payouts"];

export const ROLES: Record<RoleKey, { name: string; isStaff: boolean; permissions: PermissionKey[] }> = {
  shopper: { name: "Shopper", isStaff: false, permissions: BUYER },
  individual_seller: {
    name: "Individual Seller",
    isStaff: false,
    permissions: [...BUYER, ...SELLER_CORE, "classified.post", "listing.manage_own"],
  },
  vendor: {
    name: "Professional Vendor",
    isStaff: false,
    permissions: [...BUYER, ...SELLER_CORE, "listing.manage_own", "classified.post", "vendor.coupons"],
  },
  service_provider: {
    name: "Service Provider",
    isStaff: false,
    permissions: [...BUYER, ...SELLER_CORE, "service.manage_own"],
  },
  // Customer support: tickets only. No marketplace totals, moderation or money.
  support: {
    name: "Support",
    isStaff: true,
    permissions: ["support.handle"],
  },
  // Trust & safety. Ticket handling belongs to the support role.
  moderator: {
    name: "Moderator",
    isStaff: true,
    permissions: ["admin.dashboard", "listing.moderate", "review.moderate", "report.handle", "dispute.resolve"],
  },
  admin: {
    name: "Admin",
    isStaff: true,
    permissions: (Object.keys(PERMISSIONS) as PermissionKey[]).filter((p) => p !== "role.manage"),
  },
  super_admin: { name: "Super Admin", isStaff: true, permissions: Object.keys(PERMISSIONS) as PermissionKey[] },
};

export function permissionsForRoles(roles: string[]): Set<PermissionKey> {
  const set = new Set<PermissionKey>();
  for (const r of roles) for (const p of ROLES[r as RoleKey]?.permissions ?? []) set.add(p);
  return set;
}

/** Permissions that may be given to staff roles (buyer/seller ones come with marketplace accounts). */
const NON_STAFF = new Set<PermissionKey>([...BUYER, ...SELLER_CORE, "listing.manage_own", "classified.post", "service.manage_own", "vendor.coupons"]);
export const STAFF_PERMISSION_KEYS = (Object.keys(PERMISSIONS) as PermissionKey[]).filter((p) => !NON_STAFF.has(p));

/** Reserved for Super Admin: whoever holds it can grant themselves anything. */
export const RESERVED_PERMISSIONS: PermissionKey[] = ["role.manage"];

/** Grouping used by the roles editor. */
export const PERMISSION_GROUPS: { title: string; keys: PermissionKey[] }[] = [
  { title: "Overview & support", keys: ["admin.dashboard", "support.handle", "audit.view"] },
  { title: "Trust & safety", keys: ["listing.moderate", "review.moderate", "report.handle", "user.manage", "vendor.approve", "vendor.verify", "reputation.manage"] },
  { title: "Orders & money", keys: ["order.manage_all", "dispute.resolve", "refund.decide", "payout.approve", "finance.view", "commission.configure"] },
  { title: "Catalogue & platform", keys: ["category.manage", "marketing.manage", "settings.manage", "role.manage"] },
];

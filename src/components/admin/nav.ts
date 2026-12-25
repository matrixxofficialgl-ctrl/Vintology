import type { PermissionKey } from "@/domain/permissions";

export type AdminSection = { title: string; items: { href: string; label: string; exact?: boolean; permission: PermissionKey }[] };

// Each item carries the permission its page's <Gate> requires, so staff only
// see what they can open. The pages enforce it again server-side.
export const ADMIN_NAV: AdminSection[] = [
  { title: "Overview", items: [{ href: "/admin", label: "Dashboard", exact: true, permission: "admin.dashboard" }] },
  {
    title: "Marketplace",
    items: [
      { href: "/admin/listings", label: "Listing moderation", permission: "listing.moderate" },
      { href: "/admin/vendors", label: "Vendors", permission: "vendor.approve" },
      { href: "/admin/users", label: "Users", permission: "user.manage" },
      { href: "/admin/categories", label: "Categories", permission: "category.manage" },
      { href: "/admin/brands", label: "Brands", permission: "category.manage" },
      { href: "/admin/offers", label: "Bargains", permission: "admin.dashboard" },
    ],
  },
  {
    title: "Orders & money",
    items: [
      { href: "/admin/orders", label: "Orders", permission: "order.manage_all" },
      { href: "/admin/disputes", label: "Disputes", permission: "dispute.resolve" },
      { href: "/admin/finance", label: "Finance & refunds", permission: "finance.view" },
      { href: "/admin/payments", label: "Payment gateway", permission: "finance.view" },
      { href: "/admin/payouts", label: "Payouts", permission: "payout.approve" },
      { href: "/admin/commissions", label: "Commissions", permission: "finance.view" },
    ],
  },
  {
    title: "Trust & ops",
    items: [
      { href: "/admin/reports", label: "Reports & fraud", permission: "report.handle" },
      { href: "/admin/reviews", label: "Reviews", permission: "review.moderate" },
      { href: "/admin/trust", label: "Trust & reputation", permission: "reputation.manage" },
      { href: "/admin/support", label: "Support", permission: "support.handle" },
      { href: "/admin/assistant", label: "AI assistant", permission: "settings.manage" },
      { href: "/admin/connectors", label: "Connectors", permission: "settings.manage" },
      { href: "/admin/broadcast", label: "Broadcast", permission: "marketing.manage" },
      { href: "/admin/settings", label: "Settings", permission: "settings.manage" },
      { href: "/admin/staff", label: "Staff & roles", permission: "role.manage" },
      { href: "/admin/audit", label: "Audit log", permission: "audit.view" },
    ],
  },
];

/** First admin page this actor may open (for the account menu), or null. */
export function adminHomeFor(permissions: Set<PermissionKey>) {
  for (const s of ADMIN_NAV) for (const i of s.items) if (permissions.has(i.permission)) return i.href;
  return null;
}

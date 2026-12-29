import type { PermissionKey } from "@/domain/permissions";

/** `find`: extra words the menu's "Find a page" box matches. */
export type AdminItem = { href: string; label: string; exact?: boolean; permission: PermissionKey; find?: string };
export type AdminSection = { title: string; items: AdminItem[] };

// Each item carries the permission its page's <Gate> requires, so staff only
// see what they can open. The pages enforce it again server-side.
export const ADMIN_NAV: AdminSection[] = [
  { title: "Overview", items: [{ href: "/admin", label: "Dashboard", exact: true, permission: "admin.dashboard", find: "home sales visitors" }] },
  {
    title: "Marketplace",
    items: [
      { href: "/admin/listings", label: "Listing moderation", permission: "listing.moderate", find: "products approve reject suspend" },
      { href: "/admin/vendors", label: "Vendors", permission: "vendor.approve", find: "sellers stores shops approve verification" },
      { href: "/admin/users", label: "Users", permission: "user.manage", find: "customers buyers accounts suspend" },
      { href: "/admin/categories", label: "Categories", permission: "category.manage" },
      { href: "/admin/brands", label: "Brands", permission: "category.manage" },
      { href: "/admin/offers", label: "Bargains", permission: "admin.dashboard", find: "offers negotiations" },
      { href: "/admin/promotions", label: "Promotions", permission: "marketing.manage", find: "featured paid placement ads plans packages campaigns" },
    ],
  },
  {
    title: "Orders and money",
    items: [
      { href: "/admin/orders", label: "Orders", permission: "order.manage_all", find: "sales delivery" },
      { href: "/admin/disputes", label: "Disputes", permission: "dispute.resolve", find: "complaints problems" },
      { href: "/admin/finance", label: "Finance & refunds", permission: "finance.view", find: "ledger balance money" },
      { href: "/admin/payments", label: "Payment gateway", permission: "finance.view", find: "cards safepay stripe" },
      { href: "/admin/payouts", label: "Payouts", permission: "payout.approve", find: "pay sellers bank" },
      { href: "/admin/commissions", label: "Commissions", permission: "finance.view", find: "fees rates" },
    ],
  },
  {
    title: "Support and safety",
    items: [
      { href: "/admin/support", label: "Support", permission: "support.handle", find: "tickets messages help enquiries" },
      { href: "/admin/chat", label: "Live chat", permission: "support.handle", find: "messages customers agent handover muse ai" },
      { href: "/admin/email", label: "Email support", permission: "support.handle", find: "inbox mailbox replies auto-reply ai spam" },
      { href: "/admin/reports", label: "Reports & fraud", permission: "report.handle", find: "flags scam" },
      { href: "/admin/reviews", label: "Reviews", permission: "review.moderate", find: "ratings stars" },
      { href: "/admin/trust", label: "Trust & reputation", permission: "reputation.manage", find: "badges points" },
    ],
  },
  {
    title: "Setup",
    items: [
      { href: "/admin/settings", label: "Settings", permission: "settings.manage", find: "options rules" },
      { href: "/admin/staff", label: "Staff & roles", permission: "role.manage", find: "team permissions access admin" },
      { href: "/admin/broadcast", label: "Broadcast", permission: "marketing.manage", find: "message everyone notification announcement" },
      { href: "/admin/assistant", label: "AI assistant", permission: "settings.manage", find: "chat bot" },
      { href: "/admin/connectors", label: "Connectors", permission: "settings.manage", find: "api keys mcp muse" },
      { href: "/admin/audit", label: "Audit log", permission: "audit.view", find: "history activity" },
    ],
  },
];

/** First admin page this actor may open (for the account menu), or null. */
export function adminHomeFor(permissions: Set<PermissionKey>) {
  for (const s of ADMIN_NAV) for (const i of s.items) if (permissions.has(i.permission)) return i.href;
  return null;
}

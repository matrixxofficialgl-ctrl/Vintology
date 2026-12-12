import { DashShell, type NavSection } from "@/components/layout/side-nav";

const NAV: NavSection[] = [
  { title: "Overview", items: [{ href: "/admin", label: "Dashboard", exact: true }] },
  { title: "Marketplace", items: [{ href: "/admin/listings", label: "Listing moderation" }, { href: "/admin/vendors", label: "Vendors" }, { href: "/admin/users", label: "Users" }, { href: "/admin/categories", label: "Categories" }, { href: "/admin/offers", label: "Bargains" }] },
  { title: "Orders & money", items: [{ href: "/admin/orders", label: "Orders" }, { href: "/admin/disputes", label: "Disputes" }, { href: "/admin/finance", label: "Finance & refunds" }, { href: "/admin/payouts", label: "Payouts" }, { href: "/admin/commissions", label: "Commissions" }] },
  { title: "Trust & ops", items: [{ href: "/admin/reports", label: "Reports & fraud" }, { href: "/admin/reviews", label: "Reviews" }, { href: "/admin/support", label: "Support" }, { href: "/admin/broadcast", label: "Broadcast" }, { href: "/admin/settings", label: "Settings" }, { href: "/admin/audit", label: "Audit log" }] },
];

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <DashShell sections={NAV} heading={<p className="mb-4 inline-flex rounded-full bg-ink px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-2">Admin</p>}>
      {children}
    </DashShell>
  );
}

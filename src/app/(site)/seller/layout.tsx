import { DashShell, type NavSection } from "@/components/layout/side-nav";

const NAV: NavSection[] = [
  { title: "Seller Centre", items: [{ href: "/seller", label: "Dashboard", exact: true }, { href: "/seller/listings", label: "Listings" }, { href: "/seller/inventory", label: "Inventory" }] },
  { title: "Sales", items: [{ href: "/seller/orders", label: "Orders" }, { href: "/seller/offers", label: "Offers" }, { href: "/seller/services", label: "Service requests" }, { href: "/seller/customers", label: "Customers" }, { href: "/seller/reviews", label: "Reviews" }] },
  { title: "Business", items: [{ href: "/seller/promotions", label: "Promotions" }, { href: "/seller/coupons", label: "Coupons" }, { href: "/seller/payouts", label: "Payouts" }, { href: "/seller/settings", label: "Store settings" }, { href: "/seller/verification", label: "Verification" }] },
  { title: "Help", items: [{ href: "/account/notifications", label: "Notifications" }, { href: "/account/support", label: "Support" }] },
];

export default function SellerLayout({ children }: { children: React.ReactNode }) {
  return <DashShell sections={NAV}>{children}</DashShell>;
}

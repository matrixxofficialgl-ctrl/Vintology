import { DashShell, type NavSection } from "@/components/layout/side-nav";

const NAV: NavSection[] = [
  { title: "Shopping", items: [
    { href: "/account", label: "Overview", exact: true },
    { href: "/account/orders", label: "Orders" },
    { href: "/account/offers", label: "My offers" },
    { href: "/account/services", label: "Service requests" },
    { href: "/account/wishlist", label: "Wishlist" },
    { href: "/account/recently-viewed", label: "Recently viewed" },
    { href: "/account/following", label: "Following" },
    { href: "/account/saved-searches", label: "Saved searches" },
  ] },
  { title: "Account", items: [
    { href: "/account/notifications", label: "Notifications" },
    { href: "/account/addresses", label: "Addresses" },
    { href: "/account/profile", label: "Profile" },
    { href: "/account/security", label: "Security" },
    { href: "/account/support", label: "Support" },
  ] },
];

export default function AccountLayout({ children }: { children: React.ReactNode }) {
  return <DashShell sections={NAV}>{children}</DashShell>;
}

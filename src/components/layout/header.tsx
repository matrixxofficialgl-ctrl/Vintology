import Link from "@/components/ui/link";
import { Fragment, Suspense } from "react";
import { Heart, MessageCircle, ShoppingBag } from "lucide-react";
import { Logo } from "./logo";
import { SearchBar } from "./search-bar";
import { UserMenu } from "./user-menu";
import { adminHomeFor } from "@/components/admin/nav";
import { MobileMenu } from "./mobile-menu";
import { FashionMenu } from "./fashion-menu";
import { CurrencySwitcher } from "./currency-switcher";
import { getActor } from "@/server/auth/session";
import { cartCount } from "@/server/services/cart";
import { unreadCounts } from "@/server/services/notifications";
import { primaryVendorFor } from "@/server/services/listings";
import { buttonClass } from "@/components/ui/primitives";

export const NAV = [
  { href: "/", label: "Home" },
  { href: "/search", label: "Shop" },
  { href: "/categories", label: "Categories" },
  { href: "/classifieds", label: "Classifieds" },
  { href: "/services", label: "Services" },
  { href: "/deals", label: "Deals" },
  { href: "/bargain", label: "Bargain" },
  { href: "/stores", label: "Stores" },
];

function CountDot({ n }: { n: number }) {
  if (!n) return null;
  return <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gold px-1 text-[10px] font-bold text-ink">{n > 99 ? "99+" : n}</span>;
}

/** Drawer with the session: guests get Login / Register in it (those buttons are hidden in the phone header). */
async function MobileMenuWithUser() {
  const actor = await getActor();
  return <MobileMenu nav={NAV} user={actor ? { name: actor.name } : null} />;
}

async function HeaderActions() {
  const actor = await getActor();
  if (!actor) {
    return (
      <div className="flex items-center gap-1.5">
        <Link href="/login" className="tap hidden items-center px-3 text-sm font-medium text-ink-2 hover:text-ink sm:inline-flex">
          Login
        </Link>
        {/* cn() is plain clsx: a "hidden" passed to buttonClass loses to its base inline-flex,
            so visibility lives on a wrapper. On phones, Account in the bottom nav leads to sign-in/registration. */}
        <span className="hidden sm:inline-flex">
          <Link href="/register" className={buttonClass("primary", "sm")}>
            Register
          </Link>
        </span>
        <Link href="/login?next=/cart" aria-label="Cart" className="tap relative inline-flex items-center justify-center rounded-full p-2.5 text-ink-2 hover:bg-paper-2">
          <ShoppingBag className="h-5 w-5" />
        </Link>
      </div>
    );
  }
  const [cart, unread, vendor] = await Promise.all([cartCount(actor.userId), unreadCounts(actor.userId), primaryVendorFor(actor)]);
  return (
    <div className="flex items-center gap-0.5">
      <Link href="/account/wishlist" aria-label="Wishlist" className="tap relative hidden items-center justify-center rounded-full p-2.5 text-ink-2 hover:bg-paper-2 sm:inline-flex">
        <Heart className="h-5 w-5" />
      </Link>
      <Link href="/messages" aria-label={unread.conversations ? `Messages, ${unread.conversations} unread` : "Messages"} className="tap relative hidden items-center justify-center rounded-full p-2.5 text-ink-2 hover:bg-paper-2 sm:inline-flex">
        <MessageCircle className="h-5 w-5" />
        <CountDot n={unread.conversations} />
      </Link>
      <Link href="/cart" aria-label={cart ? `Cart, ${cart} item${cart === 1 ? "" : "s"}` : "Cart"} className="tap relative inline-flex items-center justify-center rounded-full p-2.5 text-ink-2 hover:bg-paper-2">
        <ShoppingBag className="h-5 w-5" />
        <CountDot n={cart} />
      </Link>
      <UserMenu name={actor.name} notifications={unread.notifications} hasStore={!!vendor} adminHref={adminHomeFor(actor.permissions)} />
    </div>
  );
}

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-line bg-paper/90 backdrop-blur-md">
      <div className="hidden bg-ink text-[12px] text-paper/80 sm:block">
        <div className="container-vt flex h-11 items-center justify-end lg:h-8 lg:justify-between">
          <p className="hidden lg:block">
            <span className="text-gold-2">Discover. Bargain. Buy. Sell.</span> — Make an offer on thousands of items.
          </p>
          <div className="flex items-center gap-5">
            <CurrencySwitcher />
            <Link href="/sell" className="tap inline-flex items-center whitespace-nowrap hover:text-paper">Sell on Vintology</Link>
            <Link href="/help" className="tap inline-flex items-center whitespace-nowrap hover:text-paper">Help Centre</Link>
            <Link href="/buyer-protection" className="tap inline-flex items-center whitespace-nowrap hover:text-paper">Buyer Protection</Link>
          </div>
        </div>
      </div>
      <div className="container-vt flex h-16 items-center gap-1 min-[360px]:gap-2 sm:gap-3 lg:gap-6">
        <Suspense fallback={<MobileMenu nav={NAV} />}>
          <MobileMenuWithUser />
        </Suspense>
        <Logo className="shrink-0" withWordmark size={38} responsive />
        {/* Below lg the search bar has its own row: beside the logo and buttons it had no room to type in. */}
        <div className="hidden min-w-0 flex-1 lg:block">
          <Suspense fallback={<div className="h-12 w-full rounded-full border border-line bg-white" />}>
            <SearchBar />
          </Suspense>
        </div>
        <div className="ml-auto flex items-center">
          <Suspense fallback={<div className="h-9 w-32" />}>
            <HeaderActions />
          </Suspense>
        </div>
      </div>
      <div className="container-vt pb-3 lg:hidden">
        <Suspense fallback={<div className="h-12 w-full rounded-full border border-line bg-white" />}>
          <SearchBar />
        </Suspense>
      </div>
      <nav aria-label="Primary" className="relative hidden border-t border-line/70 lg:block">
        <div className="container-vt flex h-11 items-center gap-7 text-[14px]">
          {NAV.map((n, i) => (
            <Fragment key={n.href}>
              <Link href={n.href} className="font-medium text-ink-2 transition hover:text-gold-ink">
                {n.label}
              </Link>
              {/* Fashion sits right after Shop: the marketplace's lead department. */}
              {i === 1 && <FashionMenu />}
            </Fragment>
          ))}
          <Link href="/sell" className="ml-auto font-semibold text-gold-ink hover:underline">
            Sell on Vintology →
          </Link>
        </div>
      </nav>
    </header>
  );
}

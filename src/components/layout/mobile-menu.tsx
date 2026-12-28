"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import {
  BadgeCheck, ChevronRight, Handshake, Home, LayoutGrid, LifeBuoy, Megaphone, Menu, MessageCircle, Plus, ShieldCheck, ShoppingBag, Store, Tag, User, Wrench, X, type LucideIcon,
} from "lucide-react";
import { createPortal } from "react-dom";
import { CATEGORY_TREE } from "@/domain/categories";
import { FashionDrawerSection } from "./fashion-menu";
import { Logo } from "./logo";
import { cn } from "@/lib/utils";

const NAV_ICONS: Record<string, LucideIcon> = {
  "/": Home,
  "/search": ShoppingBag,
  "/categories": LayoutGrid,
  "/classifieds": Megaphone,
  "/services": Wrench,
  "/deals": Tag,
  "/bargain": Handshake,
  "/stores": Store,
};

/** The header's top bar (sell / help / buyer protection) is hidden on phones, so its links live here. */
const SUPPORT_LINKS: { href: string; label: string; icon: LucideIcon }[] = [
  { href: "/help", label: "Help Centre", icon: LifeBuoy },
  { href: "/buyer-protection", label: "Buyer Protection", icon: ShieldCheck },
  { href: "/trust", label: "Vintology Trust", icon: BadgeCheck },
];

type MenuUser = { name: string } | null;

/**
 * Slide-in navigation drawer for phones and tablets (hidden on lg+, where the primary nav bar shows).
 * `user`: signed-in user, `null` for guests, `undefined` while the session is still streaming in.
 * Accessibility: modal dialog with a focus trap, Esc to close, focus returned to the trigger,
 * every row at least 44px tall (WCAG 2.5.8 / docs/RESPONSIVE.md).
 */
export function MobileMenu({ nav, user }: { nav: { href: string; label: string }[]; user?: MenuUser }) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);

  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <button
        ref={trigger}
        type="button"
        className="-ml-2.5 inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-paper-2 lg:hidden"
        aria-label="Open menu"
        aria-expanded={open}
        aria-controls="vt-mobile-menu"
        onClick={() => setOpen(true)}
      >
        <Menu className="h-6 w-6" />
      </button>
      {open && <Drawer nav={nav} user={user} onClose={close} />}
    </>
  );
}

function Drawer({ nav, user, onClose }: { nav: { href: string; label: string }[]; user?: MenuUser; onClose: () => void }) {
  // Only rendered after a click, so reading the pathname here never affects prerendering.
  const pathname = usePathname();
  const panel = useRef<HTMLDivElement>(null);
  const closeBtn = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    closeBtn.current?.focus();
  }, []);

  const isActive = (href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

  // Portalled to <body>: the sticky header uses backdrop-filter, which would otherwise become the
  // containing block for this fixed overlay and clip it to the header's height.
  return createPortal(
    <div className="fixed inset-0 z-50 lg:hidden" onKeyDown={(e) => trapKeys(e, panel, onClose)}>
      <div className="absolute inset-0 animate-fade-in bg-ink/50 backdrop-blur-sm" aria-hidden onClick={onClose} />
      <div
        ref={panel}
        id="vt-mobile-menu"
        role="dialog"
        aria-modal="true"
        aria-label="Site menu"
        className="absolute inset-y-0 left-0 flex w-[88%] max-w-sm animate-drawer-in flex-col bg-paper shadow-2xl"
        onClick={(e) => (e.target as HTMLElement).closest("a") && onClose()}
      >
        <div className="flex h-16 shrink-0 items-center justify-between border-b border-line px-4">
          <Logo withWordmark size={34} responsive />
          <button ref={closeBtn} type="button" aria-label="Close menu" onClick={onClose} className="-mr-1.5 inline-flex h-11 w-11 items-center justify-center rounded-full hover:bg-paper-2">
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto overscroll-contain px-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] pt-4">
          <AccountBlock user={user} />

          <nav aria-label="Menu" className="mt-4">
            <ul className="space-y-0.5">
              {nav.map((n) => {
                const Icon = NAV_ICONS[n.href] ?? ChevronRight;
                const active = isActive(n.href);
                return (
                  <li key={n.href}>
                    <Link
                      href={n.href}
                      aria-current={active ? "page" : undefined}
                      className={cn(
                        "flex min-h-11 items-center gap-3 rounded-xl px-3 text-[15px] font-medium transition",
                        active ? "bg-ink text-paper" : "text-ink hover:bg-paper-2",
                      )}
                    >
                      <Icon className={cn("h-[18px] w-[18px] shrink-0", active ? "text-gold-2" : "text-gold-ink")} />
                      {n.label}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>

          {/* Drawer links close the drawer through the panel's <a> click handler. */}
          <FashionDrawerSection />

          <p className="mb-1 mt-6 px-3 font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">Categories</p>
          <ul className="grid grid-cols-2 gap-x-1">
            {CATEGORY_TREE.map((c) => (
              <li key={c.slug} className="min-w-0">
                <Link
                  href={`/category/${c.slug}`}
                  aria-current={isActive(`/category/${c.slug}`) ? "page" : undefined}
                  className="flex min-h-11 items-center rounded-lg px-3 text-sm text-ink-2 hover:bg-paper-2 aria-[current=page]:font-semibold aria-[current=page]:text-ink"
                >
                  <span className="truncate">{c.name}</span>
                </Link>
              </li>
            ))}
          </ul>

          <p className="mb-1 mt-6 px-3 font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">Help &amp; trust</p>
          <ul>
            {SUPPORT_LINKS.map(({ href, label, icon: Icon }) => (
              <li key={href}>
                <Link href={href} className="flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm text-ink-2 hover:bg-paper-2">
                  <Icon className="h-[18px] w-[18px] shrink-0 text-ink-4" />
                  {label}
                </Link>
              </li>
            ))}
          </ul>

          <Link href="/sell" className="mt-6 flex min-h-12 items-center justify-center gap-2 rounded-full bg-gold px-5 font-semibold text-ink hover:bg-gold-2">
            <Plus className="h-5 w-5" />
            Sell on Vintology
          </Link>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function AccountBlock({ user }: { user?: MenuUser }) {
  if (user === undefined) return null;
  if (user === null) {
    return (
      <div className="rounded-2xl bg-ink p-4 text-paper">
        <p className="text-sm text-paper/80">Sign in to make offers, message sellers and track orders.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <Link href="/login" className="flex min-h-11 items-center justify-center rounded-full border border-paper/30 text-sm font-semibold hover:bg-paper/10">
            Login
          </Link>
          <Link href="/register" className="flex min-h-11 items-center justify-center rounded-full bg-gold text-sm font-semibold text-ink hover:bg-gold-2">
            Register
          </Link>
        </div>
      </div>
    );
  }
  return (
    <Link href="/account" className="flex min-h-14 items-center gap-3 rounded-2xl bg-ink px-4 py-3 text-paper">
      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gold font-semibold text-ink" aria-hidden>
        {user.name.trim().charAt(0).toUpperCase() || "?"}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-paper/70">Signed in as</span>
        <span className="block truncate font-semibold">{user.name}</span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-gold-2" />
    </Link>
  );
}

/** Esc closes; Tab / Shift+Tab cycle within the panel. */
export function trapKeys(e: KeyboardEvent, panel: RefObject<HTMLDivElement | null>, onClose: () => void) {
  if (e.key === "Escape") {
    e.stopPropagation();
    onClose();
    return;
  }
  if (e.key !== "Tab" || !panel.current) return;
  const items = panel.current.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])');
  if (!items.length) return;
  const first = items[0];
  const last = items[items.length - 1];
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/** Mobile bottom navigation (hidden on lg+). The active tab streams in; the fallback renders it neutral. */
export function BottomNav() {
  return (
    <Suspense fallback={<BottomNavView pathname={null} />}>
      <BottomNavLive />
    </Suspense>
  );
}

function BottomNavLive() {
  return <BottomNavView pathname={usePathname()} />;
}

function BottomNavView({ pathname }: { pathname: string | null }) {
  const items = [
    { href: "/", label: "Home", icon: Home },
    { href: "/categories", label: "Browse", icon: LayoutGrid },
    { href: "/sell", label: "Sell", icon: Plus, special: true },
    { href: "/messages", label: "Messages", icon: MessageCircle },
    { href: "/account", label: "Account", icon: User },
  ];
  return (
    <nav aria-label="Mobile" className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-white/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
      <div className="grid h-16 grid-cols-5">
        {items.map(({ href, label, icon: Icon, special }) => {
          const active = pathname !== null && (href === "/" ? pathname === "/" : pathname.startsWith(href));
          return (
            <Link key={href} href={href} className={cn("flex flex-col items-center justify-center gap-0.5 text-[11px] font-medium", active ? "text-ink" : "text-ink-4")}>
              {special ? (
                <span className="-mt-6 flex h-12 w-12 items-center justify-center rounded-full bg-ink text-gold-2 shadow-lg ring-4 ring-paper">
                  <Icon className="h-6 w-6" />
                </span>
              ) : (
                <Icon className={cn("h-5 w-5", active && "text-gold-ink")} />
              )}
              {label}
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

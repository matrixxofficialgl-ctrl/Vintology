"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { Home, LayoutGrid, Menu, MessageCircle, Plus, User, X } from "lucide-react";
import { CATEGORY_TREE } from "@/domain/categories";
import { cn } from "@/lib/utils";

export function MobileMenu({ nav }: { nav: { href: string; label: string }[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    document.body.style.overflow = open ? "hidden" : "";
  }, [open]);
  return (
    <>
      <button className="-ml-2 rounded-full p-2 lg:hidden" aria-label="Open menu" onClick={() => setOpen(true)}>
        <Menu className="h-6 w-6" />
      </button>
      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <div className="absolute inset-y-0 left-0 flex w-[86%] max-w-sm flex-col overflow-y-auto bg-paper p-5 shadow-2xl" onClick={(e) => (e.target as HTMLElement).closest("a") && setOpen(false)}>
            <div className="mb-5 flex items-center justify-between">
              <span className="font-display text-2xl font-semibold tracking-[0.14em]">VINTOLOGY</span>
              <button aria-label="Close menu" onClick={() => setOpen(false)} className="rounded-full p-2 hover:bg-paper-2">
                <X className="h-5 w-5" />
              </button>
            </div>
            <nav className="space-y-0.5">
              {nav.map((n) => (
                <Link key={n.href} href={n.href} className="block rounded-xl px-3 py-2.5 text-[15px] font-medium hover:bg-paper-2">
                  {n.label}
                </Link>
              ))}
            </nav>
            <p className="mb-2 mt-6 px-3 text-xs font-semibold uppercase tracking-[0.18em] text-gold-ink">Categories</p>
            <div className="grid grid-cols-2 gap-1">
              {CATEGORY_TREE.map((c) => (
                <Link key={c.slug} href={`/category/${c.slug}`} className="rounded-lg px-3 py-2 text-sm text-ink-2 hover:bg-paper-2">
                  {c.name}
                </Link>
              ))}
            </div>
            <Link href="/sell" className="mt-6 rounded-full bg-gold py-3 text-center font-semibold text-ink">
              Sell something
            </Link>
          </div>
        </div>
      )}
    </>
  );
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

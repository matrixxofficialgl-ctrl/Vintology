"use client";

import Link from "@/components/ui/link";
import { useEffect, useRef, useState } from "react";
import { Bell, ChevronDown, LayoutDashboard, LogOut, Package, Shield, Store, Tag, User } from "lucide-react";
import { logoutAction } from "@/app/actions/auth";

export function UserMenu({ name, notifications, hasStore, adminHref }: { name: string; notifications: number; hasStore: boolean; adminHref: string | null }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const btnRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const close = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") { setOpen(false); btnRef.current?.focus(); } };
    document.addEventListener("click", close);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("click", close); document.removeEventListener("keydown", esc); };
  }, []);
  const initials = name.split(" ").map((p) => p[0]).slice(0, 2).join("").toUpperCase();
  const item = "tap flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm text-ink-2 hover:bg-paper-2 hover:text-ink";
  return (
    <div ref={ref} className="relative sm:ml-1">
      <button ref={btnRef} onClick={() => setOpen((o) => !o)} aria-expanded={open} aria-haspopup="true" aria-label={notifications ? `Account menu, ${notifications} unread notifications` : "Account menu"} className="relative flex items-center justify-center gap-1.5 rounded-full p-1 sm:pr-2 hover:bg-paper-2">
        <span className="flex h-8 w-8 items-center justify-center rounded-full bg-ink font-display text-sm font-semibold text-gold-2">{initials}</span>
        <ChevronDown className="hidden h-4 w-4 text-ink-3 sm:block" />
        {notifications > 0 && <span className="absolute left-6 top-0 h-2.5 w-2.5 rounded-full border-2 border-paper bg-danger" />}
      </button>
      {open && (
        <div aria-label="Account" className="absolute right-0 top-12 z-50 w-60 rounded-2xl border border-line bg-white p-2 shadow-[var(--shadow-lift)]" onClick={() => setOpen(false)}>
          <p className="truncate px-3 pb-2 pt-1 text-xs text-ink-4">
            Signed in as <span className="font-medium text-ink-2">{name}</span>
          </p>
          <Link href="/account" className={item}><User className="h-4 w-4" /> My account</Link>
          <Link href="/account/orders" className={item}><Package className="h-4 w-4" /> Orders</Link>
          <Link href="/account/offers" className={item}><Tag className="h-4 w-4" /> My offers</Link>
          <Link href="/account/notifications" className={item}>
            <Bell className="h-4 w-4" /> Notifications
            {notifications > 0 && <span className="ml-auto rounded-full bg-gold px-1.5 text-[11px] font-bold text-ink">{notifications}</span>}
          </Link>
          <div className="my-1.5 h-px bg-line" />
          {hasStore ? (
            <Link href="/seller" className={item}><Store className="h-4 w-4" /> Seller centre</Link>
          ) : (
            <Link href="/sell" className={item}><Store className="h-4 w-4" /> Start selling</Link>
          )}
          {adminHref && <Link href={adminHref} className={item}><Shield className="h-4 w-4" /> Admin panel</Link>}
          <Link href="/account/security" className={item}><LayoutDashboard className="h-4 w-4" /> Account security</Link>
          <div className="my-1.5 h-px bg-line" />
          <form action={logoutAction}>
            <button className={`${item} w-full text-left`}><LogOut className="h-4 w-4" /> Log out</button>
          </form>
        </div>
      )}
    </div>
  );
}

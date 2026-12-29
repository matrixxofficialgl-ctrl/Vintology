"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { Suspense, useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  AlertTriangle, Banknote, Bot, CreditCard, ExternalLink, Flag, FolderTree, Handshake, History, LayoutDashboard, LifeBuoy, LogOut, Medal, Megaphone, Menu, MessageCircle, Package, Percent, Plug, Search, Settings, ShieldCheck, Sparkles, Star, Store, Tag, User, Users, Wallet, X, type LucideIcon,
} from "lucide-react";
import { logoutAction } from "@/app/actions/auth";
import { trapKeys } from "@/components/layout/mobile-menu";
import { cn } from "@/lib/utils";

const ICONS: Record<string, LucideIcon> = {
  "/admin": LayoutDashboard,
  "/admin/listings": Tag,
  "/admin/vendors": Store,
  "/admin/users": Users,
  "/admin/categories": FolderTree,
  "/admin/brands": Medal,
  "/admin/offers": Handshake,
  "/admin/promotions": Sparkles,
  "/admin/orders": Package,
  "/admin/disputes": AlertTriangle,
  "/admin/finance": Wallet,
  "/admin/payments": CreditCard,
  "/admin/payouts": Banknote,
  "/admin/commissions": Percent,
  "/admin/support": LifeBuoy,
  "/admin/chat": MessageCircle,
  "/admin/reports": Flag,
  "/admin/reviews": Star,
  "/admin/trust": ShieldCheck,
  "/admin/settings": Settings,
  "/admin/staff": User,
  "/admin/broadcast": Megaphone,
  "/admin/assistant": Bot,
  "/admin/connectors": Plug,
  "/admin/audit": History,
};

export type MenuItem = { href: string; label: string; exact?: boolean; find?: string; waiting?: number };
export type MenuSection = { title: string; items: MenuItem[] };
type Props = { sections: MenuSection[]; name: string };

const row = "flex min-h-11 items-center gap-3 rounded-lg px-3 text-sm transition lg:min-h-9";
// gold ring: the site's dark-gold focus ring is too faint on black
const quiet = "focus-visible:outline-gold-2 text-paper/80 hover:bg-paper/10 hover:text-paper";

/** Back-office menu for wide screens: always visible, scrolls on its own. */
export function AdminSidebar(props: Props) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col bg-ink text-paper lg:flex">
      <div className="px-5 pb-4 pt-6"><Brand /></div>
      <MenuBody {...props} id="side" />
    </aside>
  );
}

/** The same menu for phones and tablets, opened from the top bar. */
export function AdminDrawer(props: Props) {
  const [open, setOpen] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    trigger.current?.focus();
  }, []);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    panel.current?.querySelector("button")?.focus();
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open]);
  const waiting = props.sections.flatMap((s) => s.items).reduce((n, i) => n + (i.waiting ?? 0), 0);
  return (
    <>
      <button ref={trigger} type="button" onClick={() => setOpen(true)} aria-expanded={open} aria-controls="admin-menu" className="-ml-2 inline-flex min-h-11 items-center gap-2 rounded-lg px-2 text-sm font-medium hover:bg-paper/10">
        <Menu className="h-5 w-5" aria-hidden /> Menu
        {waiting > 0 && <Waiting n={waiting} />}
      </button>
      {open &&
        createPortal(
          <div className="fixed inset-0 z-50 lg:hidden" onKeyDown={(e) => trapKeys(e, panel, close)}>
            <div className="absolute inset-0 animate-fade-in bg-ink/60" aria-hidden onClick={close} />
            <div ref={panel} id="admin-menu" role="dialog" aria-modal="true" aria-label="Admin menu" onClick={(e) => (e.target as HTMLElement).closest("a") && close()} className="absolute inset-y-0 left-0 flex w-[88%] max-w-xs animate-drawer-in flex-col bg-ink text-paper shadow-2xl">
              <div className="flex items-center justify-between py-3 pl-5 pr-2">
                <Brand />
                <button type="button" onClick={close} aria-label="Close menu" className="inline-flex h-11 w-11 items-center justify-center rounded-lg hover:bg-paper/10">
                  <X className="h-5 w-5" />
                </button>
              </div>
              <MenuBody {...props} id="drawer" />
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}

export function Brand() {
  return (
    <p className="font-display text-xl font-semibold leading-tight">
      Vintology <span className="text-gold-2">Admin</span>
    </p>
  );
}

function Waiting({ n }: { n: number }) {
  return (
    <span className="ml-auto min-w-6 rounded-full bg-gold px-1.5 text-center text-xs font-semibold leading-5 tabular-nums text-ink">
      {n > 99 ? "99+" : n}
      <span className="sr-only"> waiting</span>
    </span>
  );
}

function MenuBody({ sections, name, id }: Props & { id: string }) {
  const [query, setQuery] = useState("");
  const words = query.trim().toLowerCase();
  const shown = sections
    .map((s) => ({ ...s, items: s.items.filter((i) => !words || `${i.label} ${i.find ?? ""}`.toLowerCase().includes(words)) }))
    .filter((s) => s.items.length > 0);
  return (
    <>
      <div className="relative mx-3 mb-3 shrink-0">
        <label htmlFor={`${id}-find`} className="sr-only">Find a page</label>
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-paper/60" aria-hidden />
        <input id={`${id}-find`} type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Find a page" autoComplete="off" className="h-11 w-full rounded-lg border border-paper/20 bg-paper/10 pl-9 pr-3 text-sm text-paper placeholder:text-paper/60 focus:border-gold-2 focus:outline-none lg:h-10" />
      </div>
      <nav aria-label="Admin" className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-4 [scrollbar-color:var(--color-ink-3)_transparent] [scrollbar-width:thin]">
        {/* the active item depends on the URL, which streams in at request time */}
        <Suspense fallback={<div className="space-y-5"><Sections sections={shown} path={null} /></div>}>
          <LiveSections sections={shown} />
        </Suspense>
        {shown.length === 0 && words && <p className="px-3 text-sm text-paper/80">No page matches “{query.trim()}”.</p>}
      </nav>
      <div className="shrink-0 border-t border-paper/15 px-3 pb-[calc(0.75rem+env(safe-area-inset-bottom))] pt-3">
        <Link href="/" className={cn(row, quiet)}><ExternalLink className="h-4 w-4 shrink-0" aria-hidden /> View shop</Link>
        <Link href="/account" className={cn(row, quiet)}><User className="h-4 w-4 shrink-0" aria-hidden /> <span className="truncate">{name}</span></Link>
        <form action={logoutAction}>
          <button className={cn(row, quiet, "w-full text-left")}><LogOut className="h-4 w-4 shrink-0" aria-hidden /> Log out</button>
        </form>
      </div>
    </>
  );
}

function LiveSections({ sections }: { sections: MenuSection[] }) {
  const list = useRef<HTMLDivElement>(null);
  // The menu is taller than most screens: bring the current page into view when it opens.
  useEffect(() => {
    list.current?.querySelector('[aria-current="page"]')?.scrollIntoView({ block: "nearest" });
  }, []);
  return (
    <div ref={list} className="space-y-5">
      <Sections sections={sections} path={usePathname()} />
    </div>
  );
}

function Sections({ sections, path }: { sections: MenuSection[]; path: string | null }) {
  return sections.map((s) => (
    <div key={s.title}>
      <p className="mb-1 px-3 text-[13px] text-paper/60">{s.title}</p>
      <ul>
        {s.items.map((i) => {
          const Icon = ICONS[i.href] ?? Settings;
          const active = path !== null && (path === i.href || (!i.exact && path.startsWith(`${i.href}/`)));
          return (
            <li key={i.href}>
              <Link href={i.href} aria-current={active ? "page" : undefined} className={cn(row, active ? "bg-paper font-semibold text-ink" : quiet)}>
                <Icon className={cn("h-4 w-4 shrink-0", active ? "text-gold-ink" : "text-gold-2")} aria-hidden />
                {i.label}
                {!!i.waiting && <Waiting n={i.waiting} />}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  ));
}

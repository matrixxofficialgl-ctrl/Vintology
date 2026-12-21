"use client";

import { Suspense, useEffect, useId, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown } from "lucide-react";
import Link from "@/components/ui/link";
import { FASHION_MENU } from "@/domain/categories";
import { cn } from "@/lib/utils";

/**
 * Desktop Fashion mega-menu (AUD-03). A disclosure button, not a hover-only menu:
 * - mouse: opens on hover (with a short close delay so moving to the panel doesn't close it)
 * - keyboard: Enter/Space toggles, Tab walks the links, Esc closes and returns focus
 * - touch (large tablets): tap toggles
 * Leaving the menu with focus or clicking elsewhere closes it.
 */
export function FashionMenu() {
  return (
    <Suspense fallback={<FashionMenuView pathname={null} />}>
      <FashionMenuLive />
    </Suspense>
  );
}

function FashionMenuLive() {
  return <FashionMenuView pathname={usePathname()} />;
}

function FashionMenuView({ pathname }: { pathname: string | null }) {
  const [open, setOpen] = useState(false);
  const [openedOn, setOpenedOn] = useState<string | null>(null);
  const panelId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const closeTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Navigating away closes the menu (derived, so no state update inside an effect).
  const isOpen = open && openedOn === pathname;
  const show = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    setOpenedOn(pathname);
    setOpen(true);
  };
  const hideSoon = () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
    closeTimer.current = setTimeout(() => setOpen(false), 150);
  };

  useEffect(() => {
    if (!isOpen) return;
    const onDown = (e: PointerEvent) => {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        buttonRef.current?.focus();
      }
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [isOpen]);

  useEffect(() => () => {
    if (closeTimer.current) clearTimeout(closeTimer.current);
  }, []);

  return (
    <div
      ref={rootRef}
      className="flex h-full items-center"
      onPointerEnter={(e) => e.pointerType === "mouse" && show()}
      onPointerLeave={(e) => e.pointerType === "mouse" && hideSoon()}
      onBlur={(e) => {
        if (!rootRef.current?.contains(e.relatedTarget as Node | null)) setOpen(false);
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={isOpen}
        aria-controls={panelId}
        onClick={() => (isOpen ? setOpen(false) : show())}
        className={cn(
          "inline-flex h-full items-center gap-1 border-y-2 border-t-transparent font-semibold tracking-wide text-royal transition",
          isOpen ? "border-b-royal" : "border-b-transparent hover:border-b-royal/40",
        )}
      >
        Fashion
        <ChevronDown className={cn("h-3.5 w-3.5 transition-transform motion-reduce:transition-none", isOpen && "rotate-180")} aria-hidden />
      </button>

      <div
        id={panelId}
        hidden={!isOpen}
        className="absolute inset-x-0 top-full z-40 border-t border-line bg-white shadow-[0_18px_40px_-18px_rgba(15,14,12,0.35)]"
      >
        <div className="container-vt grid grid-cols-[repeat(4,minmax(0,1fr))_minmax(0,1.15fr)] gap-x-10 gap-y-6 py-8">
          {FASHION_MENU.map((group) => (
            <section key={group.title} aria-labelledby={`${panelId}-${group.title}`}>
              <p id={`${panelId}-${group.title}`} className="mb-3 border-b border-royal/15 pb-2">
                <Link href={group.href} onClick={() => setOpen(false)} className="font-display text-lg text-royal hover:underline hover:underline-offset-4">
                  {group.title}
                </Link>
              </p>
              <ul className="space-y-0.5">
                {group.items.map((it) => (
                  <li key={it.href}>
                    <Link
                      href={it.href}
                      onClick={() => setOpen(false)}
                      className="-mx-2 block rounded-md px-2 py-1.5 text-[14px] text-ink-2 transition hover:bg-royal-wash hover:text-royal focus-visible:bg-royal-wash focus-visible:text-royal"
                    >
                      {it.name}
                    </Link>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <aside className="flex flex-col justify-between rounded-2xl bg-ink p-6 text-paper">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.25em] text-gold-2">Fashion</p>
              <p className="mt-3 font-display text-2xl leading-tight">New &amp; pre-loved, from trusted sellers.</p>
              <p className="mt-2 text-sm text-paper/70">Make an offer on items marked “Make an offer”.</p>
            </div>
            <Link href="/category/fashion" onClick={() => setOpen(false)} className="mt-6 inline-flex min-h-11 items-center justify-center whitespace-nowrap rounded-full bg-gold px-5 text-sm font-semibold text-ink transition hover:bg-gold-2">
              Shop all Fashion
            </Link>
          </aside>
        </div>
      </div>
    </div>
  );
}

/** Phone drawer version: one accordion per group, rows at least 44 px tall. */
export function FashionDrawerSection({ onNavigate }: { onNavigate?: () => void }) {
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const baseId = useId();
  return (
    <section aria-labelledby={`${baseId}-title`} className="mt-6">
      <div className="flex items-baseline justify-between px-3">
        <p id={`${baseId}-title`} className="font-display text-lg font-medium text-royal">
          Fashion
        </p>
        <Link href="/category/fashion" onClick={onNavigate} className="flex min-h-11 items-center text-sm font-medium text-royal underline-offset-4 hover:underline">
          Shop all
        </Link>
      </div>
      <ul className="mt-1 divide-y divide-line rounded-xl border border-line">
        {FASHION_MENU.map((group) => {
          const expanded = openGroup === group.title;
          const listId = `${baseId}-${group.title}`;
          return (
            <li key={group.title}>
              <button
                type="button"
                aria-expanded={expanded}
                aria-controls={listId}
                onClick={() => setOpenGroup(expanded ? null : group.title)}
                className="flex min-h-12 w-full items-center justify-between px-3 text-left font-display text-[16px] text-royal"
              >
                {group.title}
                <ChevronDown className={cn("h-4 w-4 transition-transform motion-reduce:transition-none", expanded && "rotate-180")} aria-hidden />
              </button>
              <ul id={listId} hidden={!expanded} className="grid grid-cols-2 gap-x-1 px-1 pb-2">
                <li className="col-span-2 min-w-0">
                  <Link href={group.href} onClick={onNavigate} className="flex min-h-11 items-center rounded-lg px-2 text-sm font-semibold text-royal hover:bg-royal-wash">
                    All {group.title}
                  </Link>
                </li>
                {group.items.map((it) => (
                  <li key={it.href} className="min-w-0">
                    <Link href={it.href} onClick={onNavigate} className="flex min-h-11 items-center rounded-lg px-2 text-sm text-ink-2 hover:bg-royal-wash hover:text-royal">
                      <span className="truncate">{it.name}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

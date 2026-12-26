"use client";

import Link from "@/components/ui/link";
import { usePathname } from "next/navigation";
import { Suspense } from "react";
import { cn } from "@/lib/utils";

export type NavItem = { href: string; label: string; exact?: boolean };
export type NavSection = { title?: string; items: NavItem[] };

export function SideNav({ sections }: { sections: NavSection[] }) {
  // the active item depends on the URL, which streams in at request time
  return (
    <Suspense fallback={<SideNavView sections={sections} path={null} />}>
      <SideNavLive sections={sections} />
    </Suspense>
  );
}

function SideNavLive({ sections }: { sections: NavSection[] }) {
  return <SideNavView sections={sections} path={usePathname()} />;
}

function SideNavView({ sections, path }: { sections: NavSection[]; path: string | null }) {
  const active = (i: NavItem) => path !== null && (i.exact ? path === i.href : path === i.href || path.startsWith(i.href + "/"));
  return (
    <>
      {/* mobile: horizontal scroller */}
      <nav aria-label="Section" className="no-scrollbar -mx-4 mb-6 flex gap-2 overflow-x-auto px-4 lg:hidden">
        {sections.flatMap((s) => s.items).map((i) => (
          <Link key={i.href} href={i.href} aria-current={active(i) ? "page" : undefined} className={cn("tap inline-flex shrink-0 items-center justify-center rounded-full border px-3.5 text-sm", active(i) ? "border-ink bg-ink text-paper" : "border-line bg-white text-ink-2")}>
            {i.label}
          </Link>
        ))}
      </nav>
      {/* desktop: sidebar */}
      <nav aria-label="Section" className="sticky top-36 hidden space-y-6 lg:block">
        {sections.map((s, n) => (
          <div key={n}>
            {s.title && <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-[0.18em] text-ink-4">{s.title}</p>}
            <ul className="space-y-0.5">
              {s.items.map((i) => (
                <li key={i.href}>
                  <Link href={i.href} aria-current={active(i) ? "page" : undefined} className={cn("tap flex items-center rounded-xl px-3 py-2 text-sm transition", active(i) ? "bg-ink font-medium text-paper" : "text-ink-2 hover:bg-paper-2")}>
                    {i.label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </nav>
    </>
  );
}

export function DashShell({ sections, nav, children, heading }: { sections?: NavSection[]; nav?: React.ReactNode; children: React.ReactNode; heading?: React.ReactNode }) {
  return (
    <div className="container-vt py-8">
      {heading}
      {/* grid-cols-1 = minmax(0,1fr): without it the phone column grows to the width of the scrolling tab strip */}
      <div className="grid grid-cols-1 gap-8 lg:grid-cols-[220px_minmax(0,1fr)]">
        <aside className="min-w-0">
          {nav ?? <SideNav sections={sections ?? []} />}
        </aside>
        <div className="min-w-0">{children}</div>
      </div>
    </div>
  );
}

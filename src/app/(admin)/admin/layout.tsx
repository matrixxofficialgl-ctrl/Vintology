import { Suspense } from "react";
import { AdminDrawer, AdminSidebar, Brand, type MenuSection } from "@/components/admin/admin-menu";
import { ADMIN_NAV } from "@/components/admin/nav";
import { getActor } from "@/server/auth/session";
import { can } from "@/server/auth/actor";
import { adminWaiting } from "@/server/services/admin";

/** What this person may open, with how many things are waiting on each page. */
async function menuFor() {
  const actor = await getActor();
  if (!actor) return { sections: [], name: "" };
  const waiting = await adminWaiting(actor);
  const sections: MenuSection[] = ADMIN_NAV.map((s) => ({
    title: s.title,
    items: s.items.filter((i) => can(actor, i.permission)).map(({ href, label, exact, find }) => ({ href, label, exact, find, waiting: waiting[href] })),
  })).filter((s) => s.items.length > 0);
  return { sections, name: actor.name };
}

async function Sidebar() {
  const menu = await menuFor();
  return menu.sections.length > 0 && <AdminSidebar {...menu} />;
}

async function TopBar() {
  const menu = await menuFor();
  if (menu.sections.length === 0) return null;
  return (
    <header className="sticky top-0 z-40 flex h-14 items-center justify-between bg-ink px-4 text-paper lg:hidden">
      <AdminDrawer {...menu} />
      <Brand />
    </header>
  );
}

/**
 * The back office has its own frame: no shop header, footer or chat button.
 * Someone who isn't staff gets no frame at all, only the "not found" page.
 */
export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="min-h-dvh lg:flex">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-full focus:bg-gold focus:px-4 focus:py-2 focus:text-ink">
        Skip to content
      </a>
      <Suspense fallback={<div className="hidden w-64 shrink-0 bg-ink lg:block" />}>
        <Sidebar />
      </Suspense>
      <div className="min-w-0 flex-1">
        <Suspense fallback={<div className="h-14 bg-ink lg:hidden" />}>
          <TopBar />
        </Suspense>
        <main id="main" className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-10 lg:py-9">
          {children}
        </main>
      </div>
    </div>
  );
}

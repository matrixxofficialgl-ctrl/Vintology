import { Suspense } from "react";
import { DashShell, SideNav, type NavSection } from "@/components/layout/side-nav";
import { ADMIN_NAV } from "@/components/admin/nav";
import { getActor } from "@/server/auth/session";
import { can } from "@/server/auth/actor";

async function AdminNav() {
  const actor = await getActor();
  const sections: NavSection[] = ADMIN_NAV.map((s) => ({ title: s.title, items: s.items.filter((i) => can(actor, i.permission)) })).filter((s) => s.items.length > 0);
  return <SideNav sections={sections} />;
}

export default function AdminLayout({ children }: { children: React.ReactNode }) {
  return (
    <DashShell
      nav={
        <Suspense fallback={null}>
          <AdminNav />
        </Suspense>
      }
      heading={<p className="mb-4 inline-flex rounded-full bg-ink px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.2em] text-gold-2">Admin</p>}
    >
      {children}
    </DashShell>
  );
}

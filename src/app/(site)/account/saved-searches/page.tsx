import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Bookmark } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { db } from "@/server/db";
import { deleteSavedSearchAction } from "@/app/actions/shop";
import { ActionButton } from "@/components/ui/action-button";
import { EmptyState, PageHeader } from "@/components/ui/primitives";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Saved searches", robots: { index: false } };

export default function SavedSearchesPage() {
  return (
    <Gate path="/account/saved-searches">
      {async (actor) => {
        const rows = await db.savedSearch.findMany({ where: { userId: actor.userId }, orderBy: { createdAt: "desc" } });
        return (
          <>
            <PageHeader title="Saved searches" description="Re-run a search or get notified when new matches appear." />
            {rows.length === 0 ? (
              <EmptyState icon={<Bookmark className="h-8 w-8" />} title="No saved searches" description="Use “Save search” on any results page." />
            ) : (
              <ul className="card divide-y divide-line">
                {rows.map((s) => {
                  const qs = new URLSearchParams(s.query as Record<string, string>).toString();
                  return (
                    <li key={s.id} className="flex items-center justify-between gap-3 p-4">
                      <Link href={`/search?${qs}`} className="tap flex min-w-0 flex-col justify-center">
                        <p className="truncate font-medium hover:text-gold-ink">{s.name}</p>
                        <p className="truncate text-[12px] text-ink-4">{qs || "All listings"} · saved {formatDate(s.createdAt)}</p>
                      </Link>
                      <ActionButton action={deleteSavedSearchAction} fields={{ id: s.id }} variant="ghost">Delete</ActionButton>
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        );
      }}
    </Gate>
  );
}

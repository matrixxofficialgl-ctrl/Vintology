import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { db } from "@/server/db";
import { reviewModerateAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, PageHeader, Stars, Table, Td, Th } from "@/components/ui/primitives";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Reviews", robots: { index: false } };

export default function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return (
    <Gate path="/admin/reviews" permission="review.moderate">
      {async () => {
        const s = (await searchParams).status;
        const status = s === "HIDDEN" || s === "PUBLISHED" ? s : "FLAGGED";
        const rows = await db.review.findMany({ where: { status }, orderBy: { createdAt: "desc" }, take: 200, include: { author: { select: { name: true } }, listing: { select: { title: true, slug: true } }, vendor: { select: { store: { select: { name: true } } } } } });
        return (
          <>
            <PageHeader title="Reviews" description="Hide abusive or off-topic reviews. Ratings are recalculated automatically." />
            <div className="mb-4 flex flex-wrap gap-1.5">{(["FLAGGED", "PUBLISHED", "HIDDEN"] as const).map((t) => <Link key={t} href={`/admin/reviews?status=${t}`} className={cn("tap inline-flex items-center justify-center rounded-full px-3 py-1 text-[13px]", status === t ? "bg-ink text-paper" : "border border-line bg-white")}>{t.toLowerCase()}</Link>)}</div>
            <Table>
              <thead><tr><Th>Review</Th><Th>About</Th><Th>Author</Th><Th /></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <Td className="max-w-md"><Stars value={r.rating} size={12} /><p className="text-sm">{r.body}</p><p className="text-[12px] text-ink-4">{timeAgo(r.createdAt)}</p></Td>
                    <Td className="text-[13px]"><Badge>{r.target.toLowerCase()}</Badge> {r.listing?.title ?? r.vendor?.store?.name}</Td>
                    <Td className="text-[13px]">{r.author.name}</Td>
                    <Td>{r.status !== "HIDDEN" ? <ActionButton action={reviewModerateAction} fields={{ reviewId: r.id, status: "HIDDEN", reason: "Violates review policy" }} confirm="Hide this review?">Hide</ActionButton> : <ActionButton action={reviewModerateAction} fields={{ reviewId: r.id, status: "PUBLISHED" }}>Restore</ActionButton>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </>
        );
      }}
    </Gate>
  );
}

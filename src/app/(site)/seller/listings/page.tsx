import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/components/ui/link";
import { Package } from "lucide-react";
import { SellerGate, VendorStatusBanner } from "@/components/seller/seller-gate";
import { listingPromotionStatus } from "@/server/services/promotions";
import { PROMOTION_STATUS } from "@/domain/promotions";
import { listVendorListings } from "@/server/services/listings";
import { listingStatusAction, deleteListingAction } from "@/app/actions/seller";
import { ActionButton } from "@/components/ui/action-button";
import { ButtonLink, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { ListingStatusBadge } from "@/components/ui/status";
import { listingHref } from "@/components/listing/listing-card";
import { formatMoney } from "@/lib/money";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Listings", robots: { index: false } };

const TABS = ["", "ACTIVE", "PENDING_REVIEW", "DRAFT", "PAUSED", "OUT_OF_STOCK", "SOLD", "REJECTED"] as const;
const NEXT: Record<string, { to: string; label: string }[]> = {
  ACTIVE: [{ to: "PAUSED", label: "Pause" }, { to: "SOLD", label: "Mark sold" }],
  PAUSED: [{ to: "ACTIVE", label: "Resume" }],
  OUT_OF_STOCK: [{ to: "PAUSED", label: "Pause" }],
  DRAFT: [{ to: "PENDING_REVIEW", label: "Submit" }],
  REJECTED: [{ to: "PENDING_REVIEW", label: "Resubmit" }],
};
const SAVED: Record<string, string> = { ACTIVE: "Your listing is live.", PENDING_REVIEW: "Saved — it's in the review queue and will go live once approved.", DRAFT: "Saved as a draft." };

export default function ListingsPage({ searchParams }: { searchParams: Promise<{ status?: string; q?: string; page?: string; saved?: string }> }) {
  return (
    <SellerGate path="/seller/listings">
      {async (actor, vendor) => {
        const sp = await searchParams;
        const status = TABS.includes(sp.status as (typeof TABS)[number]) ? (sp.status as (typeof TABS)[number]) : "";
        const page = Math.max(1, Number(sp.page) || 1);
        const { items, total } = await listVendorListings(actor, vendor.id, { status: status || undefined, q: sp.q?.slice(0, 80), page });
        const promotions = await listingPromotionStatus(actor, vendor.id, items.map((l) => l.id));
        return (
          <>
            <PageHeader title="Listings" description={`${total} listing${total === 1 ? "" : "s"}`} actions={<ButtonLink href="/seller/listings/new" variant="gold">+ New listing</ButtonLink>} />
            <VendorStatusBanner vendor={vendor} />
            {sp.saved && SAVED[sp.saved] && <p className="mb-4 rounded-2xl bg-success-wash p-3 text-sm text-success">{SAVED[sp.saved]}</p>}
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <div className="no-scrollbar flex gap-1.5 overflow-x-auto">
                {TABS.map((t) => (
                  <Link key={t} href={t ? `/seller/listings?status=${t}` : "/seller/listings"} className={cn("tap inline-flex shrink-0 items-center justify-center rounded-full px-3 py-1 text-[13px]", status === t ? "bg-ink text-paper" : "border border-line bg-white")}>
                    {t ? t.replace(/_/g, " ").toLowerCase() : "all"}
                  </Link>
                ))}
              </div>
              <form><input name="q" aria-label="Search your listings" defaultValue={sp.q} placeholder="Search your listings" className="h-9 rounded-full border border-line bg-white px-4 text-sm" />{status && <input type="hidden" name="status" value={status} />}</form>
            </div>
            {items.length === 0 ? (
              <EmptyState icon={<Package className="h-8 w-8" />} title="No listings here" action={<ButtonLink href="/seller/listings/new">Create a listing</ButtonLink>} />
            ) : (
              <Table>
                <thead><tr><Th>Listing</Th><Th>Status</Th><Th className="text-right">Price</Th><Th className="text-right">Stock</Th><Th className="text-right">Views</Th><Th /></tr></thead>
                <tbody>
                  {items.map((l) => {
                    const stock = l.variants.reduce((s, v) => s + v.stock, 0);
                    return (
                      <tr key={l.id}>
                        <Td>
                          <div className="flex items-center gap-3">
                            <div className="relative h-12 w-12 shrink-0 overflow-hidden rounded-lg bg-paper-2">{l.images[0] && <Image src={l.images[0].url} alt="" fill sizes="48px" className="object-cover" />}</div>
                            <div className="min-w-0">
                              <Link href={`/seller/listings/${l.id}`} className="tap flex items-center font-medium hover:text-gold-ink"><span className="line-clamp-1">{l.title}</span></Link>
                              <p className="text-[12px] text-ink-4">{l.category.name} · {l.kind.toLowerCase()}{l.bargainEnabled ? " · offers on" : ""} · updated {timeAgo(l.updatedAt)}</p>
                              {l.moderationNote && <p className="text-[12px] text-danger">{l.moderationNote}</p>}
                            </div>
                          </div>
                        </Td>
                        <Td>
                          <ListingStatusBadge status={l.status} />
                          {promotions && <p className="mt-1 whitespace-nowrap text-[12px] text-ink-3">{promotions.has(l.id) ? PROMOTION_STATUS[promotions.get(l.id)!].label : "Standard listing"}</p>}
                        </Td>
                        <Td className="text-right tabular-nums">{formatMoney(l.salePrice ?? l.price, l.currency)}</Td>
                        <Td className={cn("text-right tabular-nums", stock <= 3 && l.kind !== "SERVICE" && "font-semibold text-danger")}>{l.kind === "SERVICE" ? "—" : stock}</Td>
                        <Td className="text-right tabular-nums">{l.viewCount}</Td>
                        <Td>
                          <div className="flex flex-wrap justify-end gap-1.5">
                            {(NEXT[l.status] ?? []).map((n) => <ActionButton key={n.to} action={listingStatusAction} fields={{ listingId: l.id, to: n.to }} variant="ghost">{n.label}</ActionButton>)}
                            {l.status === "ACTIVE" && <Link href={listingHref(l)} className="tap inline-flex items-center justify-center px-2 py-1 text-[13px] text-ink-3 hover:underline">View</Link>}
                            <ActionButton action={deleteListingAction} fields={{ listingId: l.id }} variant="ghost" confirm="Delete this listing? This can't be undone.">Delete</ActionButton>
                          </div>
                        </Td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
            {total > 25 && (
              <div className="mt-6 flex justify-center gap-2">
                {page > 1 && <ButtonLink variant="outline" size="sm" href={`/seller/listings?page=${page - 1}${status ? `&status=${status}` : ""}`}>← Previous</ButtonLink>}
                {page * 25 < total && <ButtonLink variant="outline" size="sm" href={`/seller/listings?page=${page + 1}${status ? `&status=${status}` : ""}`}>Next →</ButtonLink>}
              </div>
            )}
          </>
        );
      }}
    </SellerGate>
  );
}

import type { Metadata } from "next";
import { randomUUID } from "node:crypto";
import { Sparkles } from "lucide-react";
import { SellerGate, VendorStatusBanner } from "@/components/seller/seller-gate";
import { PromotionForm } from "@/components/seller/promotion-form";
import { sellerPromotions } from "@/server/services/promotions";
import { promotionCancelAction } from "@/app/actions/promotions";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { needsStore, PLACEMENTS, PROMOTION_STATUS, type PlacementKey } from "@/domain/promotions";
import { formatMoney } from "@/lib/money";
import { pakistanDate } from "@/lib/pakistan-day";

export const metadata: Metadata = { title: "Promotions", robots: { index: false } };

export default function Page() {
  return (
    <SellerGate path="/seller/promotions">
      {async (actor, vendor) => {
        const d = await sellerPromotions(actor, vendor.id);
        const plans = d.plans
          .map((p) => ({ id: p.id, name: p.name, description: p.description, placements: p.placements as PlacementKey[], days: p.durationDays!, maxListings: p.maxListings, price: formatMoney(p.price!, p.currency) }))
          .filter((p) => vendor.type !== "INDIVIDUAL" || !needsStore(p.placements));
        return (
          <div className="space-y-6">
            <PageHeader title="Promotions" description="Standard listings are free. A promotion is an optional paid placement for a set number of days." />
            {!d.enabled ? (
              <EmptyState icon={<Sparkles className="h-6 w-6" />} title="Promotions aren't open yet" description="Your listings still appear in search, categories and your store at no cost. We'll post here when paid placements open." action={<ButtonLink href="/seller/listings" variant="outline">Go to your listings</ButtonLink>} />
            ) : vendor.status !== "APPROVED" ? (
              <VendorStatusBanner vendor={vendor} />
            ) : plans.length === 0 ? (
              <EmptyState icon={<Sparkles className="h-6 w-6" />} title="No plans for your account right now" description="The plans on offer are for stores and service providers." />
            ) : (
              <Card className="p-5 sm:p-6">
                <PromotionForm plans={plans} listings={d.listings} categories={d.categories.map((c) => ({ id: c.id, name: c.parent ? `${c.parent.name}: ${c.name}` : c.name }))} idempotencyKey={randomUUID()} />
              </Card>
            )}
            {d.requests.length > 0 && (
              <section aria-labelledby="yours">
                <h2 id="yours" className="mb-3 text-2xl font-semibold">Your promotions</h2>
                <ul className="space-y-3">
                  {d.requests.map((r) => {
                    const s = PROMOTION_STATUS[r.status];
                    const open = r.status === "REQUESTED" || r.status === "AWAITING_PAYMENT";
                    return (
                      <li key={r.id} className="card p-4 sm:p-5">
                        <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                          <div className="min-w-0">
                            <h3 className="font-semibold">{r.planName}</h3>
                            <p className="text-sm text-ink-3">{[...new Set(r.placements.map((p) => p.listing?.title ?? (p.category ? `${p.store?.name} in ${p.category.name}` : p.store?.name)))].join(", ")}</p>
                          </div>
                          <Badge tone={s.tone}>{s.label}</Badge>
                        </div>
                        <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
                          <div><dt className="text-[13px] text-ink-4">Placement</dt><dd>{[...new Set(r.placements.map((p) => PLACEMENTS[p.type].label))].join(", ")}</dd></div>
                          <div><dt className="text-[13px] text-ink-4">Price</dt><dd>{formatMoney(r.price, r.currency)}, {r.paymentVerifiedAt ? "paid" : "not paid"}</dd></div>
                          <div><dt className="text-[13px] text-ink-4">Dates</dt><dd>{r.startsAt && r.endsAt ? `${pakistanDate(r.startsAt)} to ${pakistanDate(r.endsAt)}` : `${r.durationDays} days once approved`}</dd></div>
                          <div><dt className="text-[13px] text-ink-4">Views while promoted</dt><dd className="tabular-nums">{r.views === null ? "Not started" : r.views.toLocaleString()}</dd></div>
                        </dl>
                        {r.status === "AWAITING_PAYMENT" && d.instructions && <p className="mt-3 whitespace-pre-line rounded-xl bg-gold-wash p-3 text-sm text-gold-ink">{d.instructions}</p>}
                        {r.decisionNote && <p className="mt-3 text-sm text-danger">{r.decisionNote}</p>}
                        {open && <div className="mt-3"><ActionButton action={promotionCancelAction} fields={{ id: r.id }} confirm="Cancel this promotion request?">Cancel request</ActionButton></div>}
                      </li>
                    );
                  })}
                </ul>
              </section>
            )}
          </div>
        );
      }}
    </SellerGate>
  );
}

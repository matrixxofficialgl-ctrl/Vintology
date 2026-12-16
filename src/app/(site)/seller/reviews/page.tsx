import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Star } from "lucide-react";
import { SellerGate } from "@/components/seller/seller-gate";
import { vendorReviews } from "@/server/services/vendor";
import { reviewResponseAction } from "@/app/actions/seller";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, EmptyState, PageHeader, Stars } from "@/components/ui/primitives";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Reviews", robots: { index: false } };

export default function Page() {
  return (
    <SellerGate path="/seller/reviews">
      {async (actor, vendor) => {
        const rows = await vendorReviews(actor, vendor.id);
        return (
          <>
            <PageHeader title="Reviews" description="Reply publicly and professionally. You can respond once per review." />
            {rows.length === 0 ? <EmptyState icon={<Star className="h-8 w-8" />} title="No reviews yet" /> : (
              <div className="space-y-4">
                {rows.map((r) => (
                  <Card key={r.id} className="p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <Stars value={r.rating} />
                      <span className="text-[12px] text-ink-4">{r.author.name} · {timeAgo(r.createdAt)} · {r.target.toLowerCase()}{r.status !== "PUBLISHED" ? "" : ""}</span>
                    </div>
                    {r.listing && <Link href={`/product/${r.listing.slug}`} className="text-[13px] text-gold-ink hover:underline">{r.listing.title}</Link>}
                    {r.status !== "PUBLISHED" && <Badge tone="warning" className="ml-2">{r.status.toLowerCase()}</Badge>}
                    {r.title && <p className="mt-2 font-semibold">{r.title}</p>}
                    <p className="mt-1 text-sm">{r.body}</p>
                    {r.sellerResponse ? (
                      <p className="mt-3 rounded-xl bg-paper-2 p-3 text-[13px]"><b>Your reply:</b> {r.sellerResponse}</p>
                    ) : (
                      <div className="mt-3"><SimpleForm action={reviewResponseAction} hidden={{ reviewId: r.id }} columns={1} submit="Post reply" fields={[{ name: "response", label: "Reply", type: "textarea", rows: 2, required: true, maxLength: 1000 }]} /></div>
                    )}
                  </Card>
                ))}
              </div>
            )}
          </>
        );
      }}
    </SellerGate>
  );
}

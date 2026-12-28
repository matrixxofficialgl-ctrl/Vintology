import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/components/ui/link";
import { CheckCircle2 } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { moderationQueue } from "@/server/services/admin";
import { moderateListingAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Listing moderation", robots: { index: false } };

const TABS = ["PENDING_REVIEW", "REJECTED", "ACTIVE", "SUSPENDED"] as const;

export default function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return (
    <Gate path="/admin/listings" permission="listing.moderate">
      {async (actor) => {
        const s = (await searchParams).status;
        const status = TABS.includes(s as (typeof TABS)[number]) ? (s as (typeof TABS)[number]) : "PENDING_REVIEW";
        const rows = await moderationQueue(actor, status);
        return (
          <>
            <PageHeader title="Listing moderation" description="Oldest first. Rejections and suspensions require a reason that is shown to the seller." />
            <div className="mb-4 flex flex-wrap gap-1.5">
              {TABS.map((t) => <Link key={t} href={`/admin/listings?status=${t}`} className={cn("tap inline-flex items-center justify-center rounded-full px-3 py-1 text-[13px]", status === t ? "bg-ink text-paper" : "border border-line bg-white")}>{t.replace("_", " ").toLowerCase()}</Link>)}
            </div>
            {rows.length === 0 ? <EmptyState icon={<CheckCircle2 className="h-8 w-8" />} title="Queue is clear" /> : (
              <div className="space-y-3">
                {rows.map((l) => (
                  <Card key={l.id} className="flex flex-col gap-4 p-4 md:flex-row">
                    <div className="relative h-28 w-28 shrink-0 overflow-hidden rounded-xl bg-paper-2">{l.images[0] && <Image src={l.images[0].url} alt="" fill sizes="112px" className="object-cover" />}</div>
                    <div className="min-w-0 flex-1 space-y-1">
                      <p className="flex flex-wrap items-center gap-2 font-semibold">{l.title}
                        {l.screeningCategories.length > 0 && <Badge tone="danger">Keyword screening: {l.screeningCategories.join(", ").replace(/_/g, " ")}</Badge>}
                      </p>
                      <p className="text-[13px] text-ink-3">{l.category.name} · {l.kind.toLowerCase()} · {formatMoney(l.price, l.currency)} · updated {timeAgo(l.updatedAt)}</p>
                      <p className="flex items-center gap-2 text-[13px]">{l.vendor.store?.name} <VerifiedBadge status={l.vendor.verificationStatus} compact /> <span className="text-ink-4">vendor {l.vendor.status.toLowerCase()}</span></p>
                      <p className="line-clamp-3 text-[13px] text-ink-3">{l.description}</p>
                      {l.moderationNote && <p className="text-[12px] text-danger">Note: {l.moderationNote}</p>}
                    </div>
                    <div className="flex w-full flex-col gap-2 md:w-72">
                      {(status === "PENDING_REVIEW" || status === "SUSPENDED") && (
                        <ActionButton action={moderateListingAction} fields={{ listingId: l.id, decision: "APPROVE" }} variant="primary" size="md" className="w-full">{status === "SUSPENDED" ? "Reinstate" : "Approve"}</ActionButton>
                      )}
                      {(status === "PENDING_REVIEW" || status === "ACTIVE") && (
                        <SimpleForm action={moderateListingAction} hidden={{ listingId: l.id, decision: status === "ACTIVE" ? "SUSPEND" : "REJECT" }} columns={1} submit={status === "ACTIVE" ? "Suspend" : "Reject"} fields={[{ name: "reason", label: "Reason", required: true, options: ["Prohibited item", "Counterfeit / replica", "Misleading information", "Poor photos", "Wrong category", "Pricing issue"], type: "select" }]} />
                      )}
                      {status === "REJECTED" && <p className="text-[12px] text-ink-4">The seller can edit and resubmit; it then returns to the pending queue.</p>}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </>
        );
      }}
    </Gate>
  );
}

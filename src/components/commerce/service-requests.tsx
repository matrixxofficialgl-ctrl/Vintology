import Link from "@/components/ui/link";
import { Wrench } from "lucide-react";
import type { Actor } from "@/server/auth/actor";
import { listServiceRequests } from "@/server/services/engagement";
import { serviceRequestAction } from "@/app/actions/shop";
import { SR_FLOW } from "@/domain/service-requests";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, EmptyState } from "@/components/ui/primitives";
import { currencySymbol, formatMoney } from "@/lib/money";
import { formatDate, titleCase } from "@/lib/utils";

const TONE: Record<string, "warning" | "info" | "success" | "danger" | "neutral" | "gold"> = {
  REQUESTED: "warning", QUOTED: "gold", ACCEPTED: "info", IN_PROGRESS: "info", DELIVERED: "info", COMPLETED: "success", DECLINED: "danger", CANCELLED: "neutral",
};

export async function ServiceRequestList({ actor, as }: { actor: Actor; as: "buyer" | "vendor" }) {
  const rows = await listServiceRequests(actor, as);
  const role = as === "buyer" ? "BUYER" : "SELLER";
  if (rows.length === 0)
    return <EmptyState icon={<Wrench className="h-8 w-8" />} title="No service requests yet" description={as === "buyer" ? "Request a quote from any service listing." : "Requests from customers will appear here."} />;
  return (
    <ul className="space-y-4">
      {rows.map((r) => {
        const steps = (SR_FLOW[r.status] ?? []).filter((s) => s.by === role);
        return (
          <li key={r.id} className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <Link href={`/service/${r.listing.slug}`} className="font-semibold hover:text-gold-ink">{r.listing.title}</Link>
                <p className="text-[13px] text-ink-4">{as === "buyer" ? r.vendor.store?.name : r.buyer.name} · {formatDate(r.createdAt)}{r.preferredDate ? ` · preferred ${formatDate(r.preferredDate)}` : ""}</p>
              </div>
              <Badge tone={TONE[r.status] ?? "neutral"}>{titleCase(r.status)}</Badge>
            </div>
            <p className="mt-3 whitespace-pre-line rounded-xl bg-paper-2 p-3 text-sm">{r.brief}</p>
            <div className="mt-3 flex flex-wrap gap-4 text-sm">
              {r.budget && <span>Budget: <b>{formatMoney(r.budget, r.listing.currency)}</b></span>}
              {r.quotedPrice && <span>Quote: <b>{formatMoney(r.quotedPrice, r.listing.currency)}</b></span>}
            </div>
            {steps.length > 0 && (
              <div className="mt-4 flex flex-wrap items-end gap-2">
                {steps.map((s) =>
                  s.to === "QUOTED" ? (
                    <SimpleForm key={s.to} action={serviceRequestAction} hidden={{ id: r.id, to: s.to }} columns={1} submit={s.label} className="flex items-end gap-2 [&>div]:mb-0" fields={[{ name: "quote", label: `Your quote (${currencySymbol(r.listing.currency)})`, required: true }]} />
                  ) : (
                    <ActionButton key={s.to} action={serviceRequestAction} fields={{ id: r.id, to: s.to }} variant={s.to === "CANCELLED" || s.to === "DECLINED" ? "ghost" : "primary"} confirm={`${s.label}?`}>
                      {s.label}
                    </ActionButton>
                  ),
                )}
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

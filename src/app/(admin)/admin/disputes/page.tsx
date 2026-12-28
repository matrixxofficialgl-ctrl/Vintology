import type { Metadata } from "next";
import { Scale } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { adminDisputes } from "@/server/services/admin";
import { disputeResolveAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { currencySymbol, formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Disputes", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/admin/disputes" permission="dispute.resolve">
      {async (actor) => {
        const rows = await adminDisputes(actor);
        return (
          <>
            <PageHeader title="Disputes" description="Seller earnings for disputed orders stay on hold until resolved." />
            {rows.length === 0 ? <EmptyState icon={<Scale className="h-8 w-8" />} title="No disputes" /> : (
              <div className="space-y-4">
                {rows.map((d) => {
                  const open = !["RESOLVED", "CLOSED"].includes(d.status);
                  return (
                    <Card key={d.id} className="p-5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <p className="font-semibold">{d.vendorOrder.order.number} · {d.vendorOrder.vendor.store?.name}</p>
                          <p className="text-[13px] text-ink-4">Opened by {d.openedBy.name} ({d.openedByRole.toLowerCase()}) · {formatDate(d.createdAt, true)} · order total {formatMoney(d.vendorOrder.total, d.vendorOrder.order.currency)}</p>
                        </div>
                        <Badge tone={open ? "danger" : "success"}>{d.status.toLowerCase().replace(/_/g, " ")}</Badge>
                      </div>
                      <p className="mt-3 font-medium">{d.reason}</p>
                      <p className="mt-1 whitespace-pre-line text-sm text-ink-3">{d.description}</p>
                      {d.messages.map((m) => <p key={m.id} className="mt-2 rounded-xl bg-paper-2 p-3 text-[13px]">{m.body}</p>)}
                      {d.resolution && <p className="mt-3 rounded-xl bg-success-wash p-3 text-sm text-success">Resolution: {d.resolution}{d.refundAmount ? ` · refunded ${formatMoney(d.refundAmount, d.vendorOrder.order.currency)}` : ""}</p>}
                      {open && (
                        <div className="mt-4 border-t border-line pt-4">
                          <SimpleForm
                            action={disputeResolveAction}
                            hidden={{ disputeId: d.id }}
                            submit="Resolve dispute"
                            fields={[
                              { name: "outcome", label: "Outcome", type: "select", required: true, options: [{ value: "refund", label: "Refund the buyer" }, { value: "release", label: "Release funds to seller" }] },
                              { name: "amount", label: `Refund amount (${currencySymbol(d.vendorOrder.order.currency)}, blank = full)` },
                              { name: "resolution", label: "Resolution note (shared with both parties)", type: "textarea", rows: 2, required: true, wide: true },
                            ]}
                          />
                        </div>
                      )}
                    </Card>
                  );
                })}
              </div>
            )}
          </>
        );
      }}
    </Gate>
  );
}

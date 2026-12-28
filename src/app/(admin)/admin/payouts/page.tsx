import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { db } from "@/server/db";
import { payoutStatusAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Payouts", robots: { index: false } };

const TONE = { PENDING: "warning", UNDER_REVIEW: "info", APPROVED: "info", PROCESSING: "info", PAID: "success", REJECTED: "danger" } as const;

export default function Page() {
  return (
    <Gate path="/admin/payouts" permission="payout.approve">
      {async () => {
        const rows = await db.payout.findMany({ orderBy: [{ status: "asc" }, { requestedAt: "desc" }], take: 200, include: { vendor: { select: { store: { select: { name: true } } } } } });
        return (
          <>
            <PageHeader title="Payouts" description="Paid and rejected payouts post ledger entries automatically." />
            <Table>
              <thead><tr><Th>Store</Th><Th>Destination</Th><Th className="text-right">Amount</Th><Th>Status</Th><Th>Actions</Th></tr></thead>
              <tbody>
                {rows.map((p) => {
                  const m = p.method as { bankName?: string; accountTitle?: string; last4?: string };
                  const open = ["PENDING", "UNDER_REVIEW", "APPROVED", "PROCESSING"].includes(p.status);
                  return (
                    <tr key={p.id}>
                      <Td>{p.vendor.store?.name}<p className="text-[12px] text-ink-4">{formatDate(p.requestedAt, true)}</p></Td>
                      <Td className="text-[13px]">{m.bankName} · {m.accountTitle} · ••{m.last4}</Td>
                      <Td className="text-right font-semibold tabular-nums">{formatMoney(p.amount)}</Td>
                      <Td><Badge tone={TONE[p.status]}>{p.status.toLowerCase().replace("_", " ")}</Badge>{p.reference && <p className="text-[11px] text-ink-4">ref {p.reference}</p>}</Td>
                      <Td>
                        {open && (
                          <div className="flex flex-wrap items-end gap-1.5">
                            {p.status === "PENDING" && <ActionButton action={payoutStatusAction} fields={{ payoutId: p.id, to: "APPROVED" }} variant="primary">Approve</ActionButton>}
                            {p.status !== "PENDING" && <SimpleForm action={payoutStatusAction} hidden={{ payoutId: p.id, to: "PAID" }} columns={1} submit="Mark paid" className="flex items-end gap-1.5 [&_label]:sr-only" fields={[{ name: "reference", label: "Bank reference", required: true, placeholder: "Bank reference" }]} />}
                            <ActionButton action={payoutStatusAction} fields={{ payoutId: p.id, to: "REJECTED", note: "Rejected by finance" }} confirm="Reject this payout? Funds return to the seller's available balance.">Reject</ActionButton>
                          </div>
                        )}
                      </Td>
                    </tr>
                  );
                })}
              </tbody>
            </Table>
          </>
        );
      }}
    </Gate>
  );
}

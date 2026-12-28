import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { financeOverview } from "@/server/services/admin";
import { refundDecisionAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, PageHeader, StatCard, Table, Td, Th } from "@/components/ui/primitives";
import { formatMoney, fromMinor } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Finance", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/admin/finance" permission="finance.view">
      {async (actor) => {
        const f = await financeOverview(actor);
        const rs = (m: number) => formatMoney(fromMinor(m));
        const canDecide = actor.permissions.has("refund.decide");
        return (
          <div className="space-y-8">
            <PageHeader title="Finance" description="Double-entry ledger. Every transaction group sums to zero." />
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-3">
              <StatCard label="Commission revenue" value={rs(f.totals.commissionMinor)} />
              <StatCard label="Platform-funded discounts" value={rs(f.totals.promotionsMinor)} />
              <StatCard label="Payment clearing balance" value={rs(f.totals.clearingMinor)} hint="Negative = funds collected from buyers" />
            </div>
            <section>
              <h2 className="mb-3 text-2xl font-semibold">Refunds</h2>
              <Table>
                <thead><tr><Th>Order</Th><Th>Reason</Th><Th className="text-right">Amount</Th><Th>Status</Th><Th /></tr></thead>
                <tbody>
                  {f.refunds.length === 0 && <tr><Td colSpan={5} className="text-center text-ink-4">No refunds.</Td></tr>}
                  {f.refunds.map((r) => (
                    <tr key={r.id}>
                      <Td>{r.vendorOrder.order.number}<p className="text-[12px] text-ink-4">{formatDate(r.createdAt)}</p></Td>
                      <Td className="text-[13px]">{r.reason}</Td>
                      <Td className="text-right tabular-nums">{formatMoney(r.amount, r.vendorOrder.order.currency)}</Td>
                      <Td><Badge tone={r.status === "REQUESTED" ? "warning" : r.status === "REJECTED" ? "danger" : "success"}>{r.status.toLowerCase()}</Badge></Td>
                      <Td>{canDecide && r.status === "REQUESTED" && <div className="flex justify-end gap-1.5"><ActionButton action={refundDecisionAction} fields={{ refundId: r.id, approve: "1" }} variant="primary" confirm={`Approve and process a refund of ${formatMoney(r.amount, r.vendorOrder.order.currency)}?`}>Approve</ActionButton><ActionButton action={refundDecisionAction} fields={{ refundId: r.id, approve: "0" }} confirm="Reject this refund?">Reject</ActionButton></div>}</Td>
                    </tr>
                  ))}
                </tbody>
              </Table>
            </section>
            <section>
              <h2 className="mb-3 text-2xl font-semibold">Seller balances</h2>
              <Table>
                <thead><tr><Th>Store</Th><Th className="text-right">Pending</Th><Th className="text-right">Available</Th><Th className="text-right">In payout</Th><Th className="text-right">Paid out</Th></tr></thead>
                <tbody>{f.sellerBalances.map((b) => <tr key={b.vendorId}><Td>{b.store}</Td><Td className="text-right tabular-nums">{rs(b.pendingMinor)}</Td><Td className="text-right tabular-nums">{rs(b.availableMinor)}</Td><Td className="text-right tabular-nums">{rs(b.holdMinor)}</Td><Td className="text-right tabular-nums">{rs(b.withdrawnMinor)}</Td></tr>)}</tbody>
              </Table>
            </section>
            <section>
              <h2 className="mb-3 text-2xl font-semibold">Recent ledger entries</h2>
              <Table>
                <thead><tr><Th>When</Th><Th>Txn</Th><Th>Account</Th><Th>Store</Th><Th className="text-right">Amount</Th><Th>Type</Th></tr></thead>
                <tbody>{f.entries.map((e) => <tr key={e.id}><Td className="text-[12px]">{formatDate(e.createdAt, true)}</Td><Td className="font-mono text-[11px] text-ink-4">{e.txnGroupId.slice(-8)}</Td><Td className="text-[12px]">{e.account}</Td><Td className="text-[13px]">{e.vendor?.store?.name ?? "Platform"}</Td><Td className={Number(e.amount) < 0 ? "text-right tabular-nums text-danger" : "text-right tabular-nums"}>{formatMoney(e.amount)}</Td><Td className="text-[12px]">{e.entryType}</Td></tr>)}</tbody>
              </Table>
            </section>
          </div>
        );
      }}
    </Gate>
  );
}

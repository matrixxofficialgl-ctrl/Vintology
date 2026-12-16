import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { db } from "@/server/db";
import { SellerGate } from "@/components/seller/seller-gate";
import { vendorFinance } from "@/server/services/payouts";
import { payoutRequestAction } from "@/app/actions/seller";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader, StatCard, Table, Td, Th } from "@/components/ui/primitives";
import { formatMoney, fromMinor } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Payouts", robots: { index: false } };

const TONE: Record<string, "warning" | "info" | "success" | "danger"> = { PENDING: "warning", APPROVED: "info", PROCESSING: "info", PAID: "success", REJECTED: "danger", FAILED: "danger" };
const ENTRY: Record<string, string> = { SALE: "Sale", COMMISSION: "Commission", RELEASE: "Released", REFUND: "Refund", PAYOUT: "Payout", ADJUSTMENT: "Adjustment" };

export default function Page() {
  return (
    <SellerGate path="/seller/payouts">
      {async (actor, vendor) => {
        const f = await vendorFinance(actor, vendor.id);
        const rs = (m: number) => formatMoney(fromMinor(m));
        const settings = await db.vendorSettings.findUnique({ where: { vendorId: vendor.id }, select: { payoutMethod: true } });
        return (
          <div className="space-y-6">
            <PageHeader title="Payouts" description="Earnings move to Available when an order is completed. Request a payout any time (minimum Rs 1,000)." />
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <StatCard label="Available" value={rs(f.balances.availableMinor)} tone="success" />
              <StatCard label="Pending release" value={rs(f.balances.pendingMinor)} hint="From orders not yet completed" />
              <StatCard label="In payout" value={rs(f.balances.onHoldMinor)} />
              <StatCard label="Paid out" value={rs(f.balances.withdrawnMinor)} />
            </div>
            <Card className="p-6">
              <h2 className="mb-1 text-xl font-semibold">Request a payout</h2>
              {settings && settings.payoutMethod ? (
                <SimpleForm action={payoutRequestAction} resetOnSuccess submit="Request payout" columns={1} className="max-w-sm" fields={[{ name: "amount", label: "Amount (Rs)", required: true, defaultValue: f.balances.availableMinor >= f.minPayoutMinor ? fromMinor(f.balances.availableMinor) : "" }]} />
              ) : (
                <p className="text-sm text-ink-3">Add your bank details in <Link href="/seller/settings" className="font-semibold text-gold-ink underline">Store settings</Link> first.</p>
              )}
            </Card>
            <section>
              <h2 className="mb-3 text-xl font-semibold">Payout history</h2>
              <Table>
                <thead><tr><Th>Requested</Th><Th className="text-right">Amount</Th><Th>Status</Th><Th>Reference</Th></tr></thead>
                <tbody>
                  {f.payouts.length === 0 && <tr><Td colSpan={4} className="text-center text-ink-4">No payouts yet.</Td></tr>}
                  {f.payouts.map((p) => <tr key={p.id}><Td>{formatDate(p.requestedAt)}</Td><Td className="text-right tabular-nums">{formatMoney(p.amount)}</Td><Td><Badge tone={TONE[p.status] ?? "neutral"}>{p.status.toLowerCase()}</Badge></Td><Td>{p.reference ?? p.note ?? "—"}</Td></tr>)}
                </tbody>
              </Table>
            </section>
            <section>
              <h2 className="mb-3 text-xl font-semibold">Ledger</h2>
              <p className="mb-3 text-[13px] text-ink-4">Every money movement on your account, append-only.</p>
              <Table>
                <thead><tr><Th>Date</Th><Th>Type</Th><Th>Account</Th><Th className="text-right">Amount</Th><Th>Memo</Th></tr></thead>
                <tbody>
                  {f.entries.map((e) => <tr key={e.id}><Td>{formatDate(e.createdAt, true)}</Td><Td>{ENTRY[e.entryType] ?? e.entryType}</Td><Td className="text-[12px] text-ink-3">{e.account.replace("VENDOR_", "").toLowerCase().replace("_", " ")}</Td><Td className={Number(e.amount) < 0 ? "text-right tabular-nums text-danger" : "text-right tabular-nums"}>{formatMoney(e.amount)}</Td><Td className="text-[12px] text-ink-3">{e.memo}</Td></tr>)}
                </tbody>
              </Table>
            </section>
          </div>
        );
      }}
    </SellerGate>
  );
}

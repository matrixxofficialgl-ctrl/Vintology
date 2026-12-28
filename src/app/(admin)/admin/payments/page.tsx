import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { paymentsOverview } from "@/server/services/payments";
import { paymentReviewResolveAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, EmptyState, PageHeader, StatCard, Table, Td, Th } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";

export const metadata: Metadata = { title: "Payment gateway", robots: { index: false } };

const REVIEW_REASON: Record<string, string> = {
  amount_mismatch: "Gateway amount or currency differs from the order",
  duplicate_charge: "Second successful charge for an already-paid order",
  late_capture: "Money arrived after the order was cancelled",
};
const fmt = (d: Date) => d.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Karachi" });
const EVENT_TONE = { PROCESSED: "success", IGNORED: "neutral", RECEIVED: "warning", FAILED: "danger" } as const;

export default function Page() {
  return (
    <Gate path="/admin/payments" permission="finance.view">
      {async (actor) => {
        const o = await paymentsOverview(actor);
        const canResolve = actor.permissions.has("refund.decide");
        return (
          <div className="space-y-6">
            <PageHeader
              title="Payment gateway"
              description="Online payments are confirmed only by a signed webhook or a server-to-server status check, never by the shopper's browser. Anything that doesn't add up is held here for a person to check."
            />

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <StatCard label="Awaiting payment" value={o.pending} hint="Open checkout sessions" />
              <StatCard label="Needs review" value={o.review.length} tone={o.review.length ? "warning" : undefined} />
              <StatCard label="Failed webhook events" value={o.failedEvents} tone={o.failedEvents ? "danger" : undefined} hint="The gateway retries these" />
            </div>

            {o.gateways.map((g) => (
              <Card key={g.key} className="p-6">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <h2 className="text-xl font-semibold">{g.label}</h2>
                  {g.configured ? <Badge tone="success">Live at checkout</Badge> : <Badge tone="warning">Not configured: hidden at checkout</Badge>}
                </div>
                <dl className="mt-4 grid grid-cols-1 gap-3 text-sm sm:grid-cols-[180px_minmax(0,1fr)]">
                  <dt className="text-ink-3">Webhook URL</dt>
                  <dd className="break-all font-mono text-[13px]">{g.webhookUrl}</dd>
                  <dt className="text-ink-3">Credentials</dt>
                  <dd className="text-ink-2">
                    Set as Worker secrets (never in code): <code>SAFEPAY_API_KEY</code>, <code>SAFEPAY_SECRET_KEY</code>, <code>SAFEPAY_WEBHOOK_SECRET</code>, plus the variable <code>SAFEPAY_ENV</code> (<code>sandbox</code> or <code>production</code>).
                  </dd>
                </dl>
              </Card>
            ))}

            <Card className="p-6">
              <h2 className="mb-4 text-xl font-semibold">Needs review</h2>
              {o.review.length === 0 ? (
                <EmptyState title="Nothing to review" description="Mismatched amounts, duplicate charges and late payments show up here." />
              ) : (
                <div className="space-y-4">
                  {o.review.map((p) => (
                    <div key={p.id} className="rounded-2xl border border-line p-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <p className="font-semibold">
                          {p.order.number} · {formatMoney(p.amount, p.currency)} · {p.provider}
                        </p>
                        <span className="text-[13px] text-ink-4">{fmt(p.updatedAt)}</span>
                      </div>
                      <p className="mt-1 text-sm text-ink-2">{REVIEW_REASON[p.failureCode ?? ""] ?? p.failureCode ?? "Flagged"}</p>
                      {p.providerRef && <p className="mt-1 font-mono text-[12px] text-ink-4">Gateway ref {p.providerRef}</p>}
                      {canResolve && (
                        <SimpleForm
                          className="mt-3"
                          columns={1}
                          action={paymentReviewResolveAction}
                          hidden={{ paymentId: p.id }}
                          submit="Mark as handled"
                          fields={[{ name: "note", label: "What was done (e.g. refunded in the gateway dashboard, ref …)", required: true, maxLength: 500 }]}
                        />
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="overflow-hidden">
              <h2 className="p-6 pb-2 text-xl font-semibold">Recent webhook events</h2>
              {o.events.length === 0 ? (
                <p className="px-6 pb-6 text-sm text-ink-3">No events received yet.</p>
              ) : (
                <Table>
                  <thead>
                    <tr>
                      <Th>Received</Th>
                      <Th>Type</Th>
                      <Th>Status</Th>
                      <Th>Gateway ref</Th>
                      <Th>Note</Th>
                    </tr>
                  </thead>
                  <tbody>
                    {o.events.map((e) => (
                      <tr key={e.id}>
                        <Td className="whitespace-nowrap">{fmt(e.receivedAt)}</Td>
                        <Td>{e.type}</Td>
                        <Td><Badge tone={EVENT_TONE[e.status]}>{e.status.toLowerCase()}</Badge></Td>
                        <Td className="font-mono text-[12px]">{e.providerRef ?? "—"}</Td>
                        <Td className="text-ink-3">{e.error ?? (e.attempts > 1 ? `${e.attempts} deliveries` : "")}</Td>
                      </tr>
                    ))}
                  </tbody>
                </Table>
              )}
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}

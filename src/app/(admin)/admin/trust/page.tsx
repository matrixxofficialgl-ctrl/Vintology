import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { trustOverview } from "@/server/services/reputation";
import { earlyAdopterWindowAction, reputationAdjustAction, reputationRecomputeAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Card, PageHeader } from "@/components/ui/primitives";
import { BADGE_INFO, LEVELS, POINTS, type BadgeKey } from "@/domain/reputation";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Trust & reputation", robots: { index: false } };

const day = (iso?: string) => (iso ? iso.slice(0, 10) : undefined);

export default function Page() {
  return (
    <Gate path="/admin/trust" permission="reputation.manage">
      {async (actor) => {
        const o = await trustOverview(actor);
        const lvl = (subject: string, key: string) => o.levels.find((l) => l.subject === subject && l.level === key)?._count._all ?? 0;
        const badge = (subject: string, key: string) => o.badges.find((b) => b.subject === subject && b.badge === key)?._count._all ?? 0;
        return (
          <div className="space-y-6">
            <PageHeader
              title="Trust & reputation"
              description={`Policy v${o.policyVersion}. Last recalculated ${o.lastComputedAt ? formatDate(o.lastComputedAt, true) : "never"}. Updates every 15 minutes; full recompute daily at 03:00 UTC.`}
              actions={<ActionButton action={reputationRecomputeAction} fields={{}} variant="primary" size="md">Recalculate everyone</ActionButton>}
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Trust levels</h2>
                <table className="mt-3 w-full text-sm">
                  <thead className="text-left text-ink-4"><tr><th className="py-1.5 font-normal">Level</th><th className="font-normal">Min points</th><th className="text-right font-normal">Stores</th><th className="text-right font-normal">Buyers</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {LEVELS.map((l) => <tr key={l.key}><td className="py-1.5">{l.label}</td><td className="font-mono">{l.min}</td><td className="text-right">{lvl("VENDOR", l.key)}</td><td className="text-right">{lvl("USER", l.key)}</td></tr>)}
                  </tbody>
                </table>
                <p className="mt-2 text-[12px] text-ink-4">Counts members with a computed snapshot; everyone else is New.</p>
              </Card>
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Active badges</h2>
                <table className="mt-3 w-full text-sm">
                  <thead className="text-left text-ink-4"><tr><th className="py-1.5 font-normal">Badge</th><th className="text-right font-normal">Stores</th><th className="text-right font-normal">Buyers</th></tr></thead>
                  <tbody className="divide-y divide-line">
                    {(Object.keys(BADGE_INFO) as BadgeKey[]).map((b) => <tr key={b}><td className="py-1.5" title={BADGE_INFO[b].description}>{BADGE_INFO[b].label}</td><td className="text-right">{badge("VENDOR", b)}</td><td className="text-right">{badge("USER", b)}</td></tr>)}
                  </tbody>
                </table>
                <p className="mt-2 text-[12px] text-ink-4">Criteria are published at <Link href="/trust" className="underline">/trust</Link>.</p>
              </Card>
            </div>

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Manual adjustment</h2>
                <p className="mb-3 text-[13px] text-ink-4">Adds an ADMIN_ADJUSTMENT event (−100 to +100). Events are never edited or deleted; every adjustment is audited with your reason.</p>
                <SimpleForm
                  action={reputationAdjustAction}
                  resetOnSuccess
                  submit="Record adjustment"
                  fields={[
                    { name: "subject", label: "Applies to", type: "select", required: true, options: [{ value: "VENDOR", label: "Store / seller (vendor ID)" }, { value: "USER", label: "Buyer (user ID)" }] },
                    { name: "subjectId", label: "Vendor or user ID", required: true },
                    { name: "points", label: "Points", type: "number", required: true },
                    { name: "reason", label: "Reason (kept in the audit log)", type: "textarea", required: true, wide: true, rows: 2 },
                  ]}
                />
              </Card>
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Early-adopter period</h2>
                <p className="mb-3 text-[13px] text-ink-4">Members who joined between these dates (UTC, inclusive) get the Early adopter badge. Clear both to turn it off. Saving recalculates everyone.</p>
                <SimpleForm
                  action={earlyAdopterWindowAction}
                  submit="Save period"
                  fields={[
                    { name: "from", label: "From", type: "date", defaultValue: day(o.earlyAdopterWindow?.from) },
                    { name: "until", label: "Until", type: "date", defaultValue: day(o.earlyAdopterWindow?.until) },
                  ]}
                />
              </Card>
            </div>

            <Card className="p-5">
              <h2 className="text-lg font-semibold">Recent reputation events</h2>
              <p className="mb-3 text-[13px] text-ink-4">Append-only ledger. Sale +{POINTS.SALE_COMPLETED}, purchase +{POINTS.PURCHASE_COMPLETED}, verification +{POINTS.IDENTITY_VERIFIED}, refund {POINTS.ORDER_REFUNDED}, lost dispute {POINTS.DISPUTE_RESOLVED}.</p>
              {o.events.length === 0 ? <p className="text-sm text-ink-4">No events yet. They appear once orders complete.</p> : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-ink-4"><tr><th className="py-1.5 font-normal">When</th><th className="font-normal">Subject</th><th className="font-normal">Event</th><th className="font-normal">Source</th><th className="text-right font-normal">Points</th></tr></thead>
                    <tbody className="divide-y divide-line">
                      {o.events.map((e) => (
                        <tr key={e.id}>
                          <td className="py-1.5 whitespace-nowrap">{formatDate(e.createdAt, true)}</td>
                          <td className="font-mono text-[12px]">{e.subject === "VENDOR" ? "store" : "buyer"} {e.subjectId.slice(0, 10)}…</td>
                          <td>{e.type.toLowerCase().replaceAll("_", " ")}</td>
                          <td className="font-mono text-[12px]">{e.sourceType} {e.sourceId.slice(0, 10)}…</td>
                          <td className={e.points < 0 ? "text-right text-danger" : "text-right"}>{e.points > 0 ? `+${e.points}` : e.points}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}

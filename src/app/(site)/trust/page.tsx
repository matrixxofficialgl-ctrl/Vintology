import type { Metadata } from "next";
import { pageMetadata } from "@/domain/seo";
import { TrustBadge } from "@/components/brand/trust-badge";
import { BADGE_INFO, LEVELS, LEVEL_INFO, POINTS, TRUST_DISCLAIMER, type BadgeKey } from "@/domain/reputation";

export const metadata: Metadata = pageMetadata({
  title: "Vintology Trust: Levels and Badges Explained",
  description: "How Vintology trust levels and reputation badges are earned from verified marketplace activity, and what they tell you about a buyer or seller.",
  path: "/trust",
  absolute: true,
});

// Everything on this page is generated from src/domain/reputation.ts, the same
// policy the scoring engine uses, so the published criteria can't drift.
const EARN: [string, number | string][] = [
  ["Completed sale (seller)", POINTS.SALE_COMPLETED],
  ["Completed service (provider)", POINTS.SERVICE_COMPLETED],
  ["Completed purchase (buyer)", POINTS.PURCHASE_COMPLETED],
  ["Completed order at a negotiated price (both sides)", `+${POINTS.BARGAIN_COMPLETED} extra`],
  ["Verified-purchase review (seller): 5★ / 4★ / 3★ / 2★ / 1★", Object.entries(POINTS.REVIEW_BY_RATING).sort((a, b) => +b[0] - +a[0]).map(([, v]) => (v > 0 ? `+${v}` : v)).join(" / ")],
  ["Identity or business verification approved (seller)", POINTS.IDENTITY_VERIFIED],
  ["Approved refund (seller)", POINTS.ORDER_REFUNDED],
  ["Dispute resolved with a refund to the buyer (seller)", POINTS.DISPUTE_RESOLVED],
];

export default function TrustPage() {
  return (
    <div>
      <section className="relative overflow-hidden bg-ink text-paper">
        <div aria-hidden className="absolute inset-0 opacity-[0.07] [background-image:linear-gradient(#fff_1px,transparent_1px),linear-gradient(90deg,#fff_1px,transparent_1px)] [background-size:56px_56px]" />
        <div className="container-vt relative py-16 sm:py-20">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-gold-2">Vintology Trust</p>
          <h1 className="mt-4 max-w-4xl text-[clamp(2.5rem,6vw,4.75rem)] leading-[1.04]">
            Reputation you earn. <span className="text-[#b7bec6]">Never reputation you buy.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-paper/75">
            Trust levels and badges come only from verified activity on Vintology: completed orders, reviews from real purchases, staff-approved verification and how problems were resolved. Nobody can set their own score.
          </p>
        </div>
      </section>

      <div className="container-vt space-y-14 py-14">
        <section>
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">Levels</p>
          <h2 className="mt-2 text-3xl">Four trust levels</h2>
          <div className="mt-6 grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {LEVELS.map((l) => (
              <div key={l.key} className="card p-5">
                <TrustBadge level={l.key} badges={[]} size="sm" />
                <p className="mt-3 text-sm text-ink-3">{LEVEL_INFO[l.key]}</p>
                <p className="mt-2 font-mono text-[12px] text-ink-4">{l.min} points or more</p>
              </div>
            ))}
          </div>
        </section>

        <section>
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">Points</p>
          <h2 className="mt-2 text-3xl">How points are earned and lost</h2>
          <div className="card mt-6 overflow-hidden">
            <table className="w-full text-sm">
              <tbody className="divide-y divide-line">
                {EARN.map(([label, pts]) => (
                  <tr key={label}><td className="p-4 text-ink-2">{label}</td><td className="p-4 text-right font-mono">{typeof pts === "number" && pts > 0 ? `+${pts}` : pts}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
          <ul className="mt-4 list-disc space-y-1 pl-6 text-sm text-ink-3">
            <li>Buyer and seller reputation are separate. Shopping never raises the score of a store you own, and orders between a store and its own members don&apos;t count.</li>
            <li>Cancelled orders, unfinished bargains and accepted offers that are never paid earn nothing. Each order, review or decision counts once.</li>
            <li>If a review is removed or a verification is withdrawn, the points are reversed with a new entry; history is never edited.</li>
            <li>Scores are recalculated automatically every 15 minutes.</li>
          </ul>
        </section>

        <section>
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">Badges</p>
          <h2 className="mt-2 text-3xl">Badges and exactly how to earn them</h2>
          <div className="mt-6 grid grid-cols-1 gap-4 md:grid-cols-2">
            {(Object.keys(BADGE_INFO) as BadgeKey[]).map((b) => (
              <div key={b} className="card p-5">
                <TrustBadge level="NEW" badges={[b]} size="xs" />
                <h3 className="mt-2 text-xl">{BADGE_INFO[b].label}</h3>
                <p className="mt-1 text-sm text-ink-3">{BADGE_INFO[b].description}</p>
                <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-4">For {BADGE_INFO[b].appliesTo.map((s) => (s === "VENDOR" ? "sellers" : "buyers")).join(" & ")}</p>
              </div>
            ))}
          </div>
        </section>

        <p className="rounded-2xl border border-line bg-paper-2 p-5 text-sm text-ink-3">{TRUST_DISCLAIMER} Questions? Contact support from your account.</p>
      </div>
    </div>
  );
}

import Link from "@/components/ui/link";
import { TrustBadge } from "./trust-badge";
import { Card } from "@/components/ui/primitives";
import { LEVELS, TRUST_DISCLAIMER, type BadgeKey, type TrustLevelKey } from "@/domain/reputation";
import { formatDate } from "@/lib/utils";

const EVENT_LABEL: Record<string, string> = {
  SALE_COMPLETED: "Completed sale",
  SERVICE_COMPLETED: "Completed service",
  PURCHASE_COMPLETED: "Completed purchase",
  BARGAIN_COMPLETED: "Completed negotiated order",
  REVIEW_RECEIVED: "Review received",
  REVIEW_REMOVED: "Review removed",
  IDENTITY_VERIFIED: "Verification approved",
  VERIFICATION_REVOKED: "Verification withdrawn",
  ORDER_REFUNDED: "Order refunded",
  DISPUTE_RESOLVED: "Dispute resolved with a refund",
  ADMIN_ADJUSTMENT: "Adjustment by Vintology",
};

type Detail = {
  score: number;
  level: TrustLevelKey | string;
  next: { label: string; pointsNeeded: number } | null;
  computedAt: Date | null;
  badges: { badge: BadgeKey; label: string; reason: string; awardedAt: Date }[];
  events: { id: string; type: string; points: number; createdAt: Date }[];
};

/** Owner-only trust details (seller dashboard / buyer account). */
export function TrustPanel({ title, detail, scopeNote }: { title: string; detail: Detail; scopeNote: string }) {
  const current = LEVELS.find((l) => l.key === detail.level) ?? LEVELS[0];
  const nextMin = detail.next ? detail.score + detail.next.pointsNeeded : current.min;
  const pct = detail.next ? Math.max(0, Math.min(100, ((detail.score - current.min) / (nextMin - current.min)) * 100)) : 100;
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">Vintology Trust</p>
          <h2 className="mt-1 text-lg font-semibold">{title}</h2>
          <p className="text-[13px] text-ink-4">{scopeNote}</p>
        </div>
        <TrustBadge level={detail.level} badges={detail.badges.map((b) => b.badge)} size="md" />
      </div>

      <div className="mt-4">
        <div className="flex items-baseline justify-between text-[13px]">
          <span><b className="text-ink">{detail.score}</b> <span className="text-ink-4">points · {current.label}</span></span>
          <span className="text-ink-4">{detail.next ? `${detail.next.pointsNeeded} to ${detail.next.label}` : "Highest level"}</span>
        </div>
        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-paper-2" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(pct)} aria-label="Progress to next trust level">
          <div className="h-full rounded-full bg-gold" style={{ width: `${pct}%` }} />
        </div>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 md:grid-cols-2">
        <div>
          <h3 className="text-sm font-semibold">Badges</h3>
          {detail.badges.length === 0 ? (
            <p className="mt-1 text-[13px] text-ink-4">No badges yet. <Link href="/trust" className="underline">See how to earn them</Link>.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {detail.badges.map((b) => (
                <li key={b.badge} className="text-[13px]"><b>{b.label}</b> <span className="text-ink-4">— {b.reason}</span></li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-sm font-semibold">Recent activity</h3>
          {detail.events.length === 0 ? (
            <p className="mt-1 text-[13px] text-ink-4">Points appear once transactions complete.</p>
          ) : (
            <ul className="mt-2 divide-y divide-line text-[13px]">
              {detail.events.slice(0, 8).map((e) => (
                <li key={e.id} className="flex justify-between gap-3 py-1.5">
                  <span>{EVENT_LABEL[e.type] ?? e.type} <span className="text-ink-4">· {formatDate(e.createdAt)}</span></span>
                  <span className={e.points < 0 ? "text-danger" : e.points > 0 ? "text-success" : "text-ink-4"}>{e.points > 0 ? `+${e.points}` : e.points}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <p className="mt-4 text-[12px] text-ink-4">
        {detail.computedAt ? `Last recalculated ${formatDate(detail.computedAt, true)}. ` : "Not calculated yet. "}Updates every 15 minutes. {TRUST_DISCLAIMER}
      </p>
    </Card>
  );
}

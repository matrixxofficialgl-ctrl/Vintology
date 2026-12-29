import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { ChatHeader } from "@/components/admin/chat-header";
import { chatReport } from "@/server/services/live-chat-staff";
import { CHAT_TOPICS, isChatTopic } from "@/domain/live-chat";
import { Badge, Card, StatCard } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Live chat reports", robots: { index: false } };

const PERIODS = [1, 7, 30, 90];
const time = (s: number | null) => (s === null ? "–" : s < 90 ? `${Math.round(s)} s` : s < 5400 ? `${Math.round(s / 60)} min` : s < 172_800 ? `${Math.round(s / 3600)} h` : `${Math.round(s / 86_400)} days`);

export default function Page({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  return (
    <Gate path="/admin/chat/reports" permission="support.handle">
      {async (actor) => {
        const wanted = Number((await searchParams).days);
        const days = PERIODS.includes(wanted) ? wanted : 7;
        const r = await chatReport(actor, days);
        return (
          <>
            <ChatHeader actor={actor} current="/admin/chat/reports" />
            <nav aria-label="Period" className="mb-4 flex flex-wrap gap-2">
              {PERIODS.map((d) => <Link key={d} href={`/admin/chat/reports?days=${d}`} aria-current={d === days ? "page" : undefined} className={cn("inline-flex min-h-11 items-center rounded-xl px-3 text-sm", d === days ? "bg-gold-wash font-semibold text-gold-ink ring-1 ring-gold/40" : "text-ink-2 hover:bg-paper-2")}>{d === 1 ? "24 hours" : `${d} days`}</Link>)}
            </nav>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Chats" value={r.total} hint={`${r.today} today`} />
              <StatCard label="Waiting now" value={r.waitingNow} tone={r.waitingNow ? "warning" : undefined} hint="For a person" />
              <StatCard label="Unanswered now" value={r.unansweredNow} tone={r.unansweredNow ? "warning" : undefined} />
              <StatCard label="Escalated" value={r.escalated} />
              <StatCard label="Resolved by the AI" value={r.aiResolved} hint="Confirmed by the customer or an agent" />
              <StatCard label="Resolved by people" value={r.humanResolved} />
              <StatCard label="Ended unresolved" value={r.closedUnresolved} hint="Closed or left by the customer" />
              <StatCard label="Reopened" value={r.reopened} />
              <StatCard label="First answer" value={time(r.firstAnswerSeconds)} hint="Average, AI or person" />
              <StatCard label="Reply by a person" value={time(r.humanReplySeconds)} hint="Average wait" />
              <StatCard label="Time to resolve" value={time(r.resolutionSeconds)} hint="Average" />
              <StatCard label="Handed to a person" value={r.handoverRate === null ? "–" : `${Math.round(r.handoverRate * 100)}%`} hint={`${r.handedOver} of ${r.total}`} />
              <StatCard label="Rating" value={r.rating === null ? "–" : r.rating.toFixed(1)} hint={r.ratings ? `${r.ratings} ratings, of 5` : "No ratings yet"} />
            </div>
            <div className="mt-6 grid grid-cols-1 gap-6 xl:grid-cols-2">
              <Bars title="What people write about" rows={r.topics.map((t) => ({ label: isChatTopic(t.topic) ? CHAT_TOPICS[t.topic] : t.topic, count: t.count }))} />
              <Bars title="Why the AI handed over" rows={r.handoverReasons.map((x) => ({ label: x.reason, count: x.count }))} />
            </div>
            <Card className="mt-6 p-5 sm:p-6">
              <h2 className="mb-4 text-xl font-semibold">Team</h2>
              <ul className="divide-y divide-line text-sm">
                {r.agents.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 py-3">
                    <span className="flex items-center gap-2 font-medium">{a.name}<Badge tone={a.online ? "success" : "neutral"}>{a.online ? "Online" : "Offline"}</Badge></span>
                    <span className="text-ink-3">{a.openChats} open, {a.replies} replies, {a.replySeconds === null ? "no reply time yet" : `${time(a.replySeconds)} on average`}</span>
                  </li>
                ))}
              </ul>
            </Card>
          </>
        );
      }}
    </Gate>
  );
}

function Bars({ title, rows }: { title: string; rows: { label: string; count: number }[] }) {
  const most = Math.max(1, ...rows.map((r) => r.count));
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="mb-4 text-xl font-semibold">{title}</h2>
      {rows.length === 0 ? <p className="text-sm text-ink-3">Nothing in this period.</p> : (
        <ul className="space-y-3 text-sm">
          {rows.map((r) => (
            <li key={r.label}>
              <span className="flex justify-between gap-3"><span className="min-w-0 break-words">{r.label}</span><span className="tabular-nums">{r.count}</span></span>
              <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-paper-2"><span className="block h-full rounded-full bg-gold" style={{ width: `${(r.count / most) * 100}%` }} /></span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

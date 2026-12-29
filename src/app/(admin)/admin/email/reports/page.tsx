import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { EmailHeader } from "@/components/admin/email-header";
import { emailReport } from "@/server/services/email-support";
import { Card, StatCard } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Email support reports", robots: { index: false } };

const time = (hours: number | null) => (hours === null ? "–" : hours < 1 ? `${Math.max(1, Math.round(hours * 60))} min` : hours < 48 ? `${Math.round(hours)} h` : `${Math.round(hours / 24)} days`);

export default function Page() {
  return (
    <Gate path="/admin/email/reports" permission="support.handle">
      {async (actor) => {
        const r = await emailReport(actor);
        const most = Math.max(1, ...r.topics.map((t) => t.count));
        return (
          <>
            <EmailHeader current="/admin/email/reports" />
            <p className="mb-4 text-[15px] text-ink-3">The last {r.days} days, counted from the saved emails. Spam and automatic mail count only in “Emails received”.</p>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <StatCard label="Emails received" value={r.emails} hint={`${r.spam} spam`} />
              <StatCard label="Conversations" value={r.cases} hint={`${r.buyers} from buyers, ${r.sellers} from sellers`} />
              <StatCard label="Unanswered" value={r.unanswered} tone={r.unanswered ? "warning" : undefined} />
              <StatCard label="Escalated" value={r.escalated} />
              <StatCard label="Answered automatically" value={r.auto} />
              <StatCard label="Sent after approval" value={r.reviewed} />
              <StatCard label="First reply" value={time(r.response)} hint="Average" />
              <StatCard label="Time to resolve" value={time(r.resolution)} hint="Average" />
              <StatCard label="AI chose the right topic" value={r.checked ? `${Math.round((r.correct / r.checked) * 100)}%` : "–"} hint={r.checked ? `${r.correct} of ${r.checked} checked by a person` : "No topic checked yet"} />
              <StatCard label="Failed to send" value={r.failed} tone={r.failed ? "danger" : undefined} hint="Later bounces aren't counted" />
              <StatCard label="Customer satisfaction" value="–" hint="Not asked yet" />
            </div>
            <Card className="mt-6 p-5 sm:p-6">
              <h2 className="mb-4 text-xl font-semibold">What people write about</h2>
              {r.topics.length === 0 ? <p className="text-sm text-ink-3">No emails in this period.</p> : (
                <ul className="max-w-2xl space-y-3 text-sm">
                  {r.topics.map((t) => (
                    <li key={t.label}>
                      <span className="flex justify-between gap-3"><span>{t.label}</span><span className="tabular-nums">{t.count}</span></span>
                      <span aria-hidden className="mt-1 block h-1.5 rounded-full bg-paper-2"><span className="block h-full rounded-full bg-gold" style={{ width: `${(t.count / most) * 100}%` }} /></span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </>
        );
      }}
    </Gate>
  );
}

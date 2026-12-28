import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { assistantUsage } from "@/server/services/assistant";
import { assistantSettingsAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { Card, PageHeader } from "@/components/ui/primitives";
import { ASSISTANT_LIMITS, ASSISTANT_MODELS } from "@/domain/assistant";
import { LIMITS } from "@/server/rate-limit";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "AI assistant", robots: { index: false } };

const OUTCOMES = [
  ["OK", "Answered"],
  ["ESCALATED", "Handed to support"],
  ["ERROR", "Provider error (fallback shown)"],
  ["TIMEOUT", "Timed out (fallback shown)"],
  ["UNAVAILABLE", "Assistant off / unavailable"],
  ["RATE_LIMITED", "Rate limited"],
  ["REJECTED", "Rejected input"],
] as const;

export default function Page() {
  return (
    <Gate path="/admin/assistant" permission="settings.manage">
      {async (actor) => {
        const u = await assistantUsage(actor);
        const count = (o: string) => u.byOutcome.find((r) => r.outcome === o)?._count._all ?? 0;
        const total = u.byOutcome.reduce((n, r) => n + r._count._all, 0);
        const failed = count("ERROR") + count("TIMEOUT");
        return (
          <div className="space-y-6">
            <PageHeader
              title="AI assistant"
              description="Cloudflare Workers AI, called server-side only. The model never queries the database: it gets the user's own order, offer and store summaries, never seller minimums, payment details, documents or ledgers."
            />

            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Settings</h2>
                <p className="mb-3 text-[13px] text-ink-4">Turning it off shows shoppers a link to the Help Centre instead. Nothing else on the site depends on the assistant.</p>
                <SimpleForm
                  action={assistantSettingsAction}
                  submit="Save settings"
                  columns={1}
                  fields={[
                    { name: "enabled", label: "Assistant enabled", type: "checkbox", defaultValue: u.settings.enabled ? "on" : "" },
                    { name: "model", label: "Model", type: "select", required: true, defaultValue: u.settings.model, options: ASSISTANT_MODELS.map((m) => ({ value: m.id, label: m.label })) },
                  ]}
                />
              </Card>
              <Card className="p-5">
                <h2 className="text-lg font-semibold">Limits</h2>
                <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
                  <li>{LIMITS.assistant.limit} messages per 10 minutes, {LIMITS.assistantDaily.limit} per day, per account (or per IP when signed out)</li>
                  <li>Up to {ASSISTANT_LIMITS.maxMessages} turns of history, {ASSISTANT_LIMITS.maxMessageChars} characters per message</li>
                  <li>Answers capped at {ASSISTANT_LIMITS.maxOutputTokens} tokens; first token within {ASSISTANT_LIMITS.firstTokenTimeoutMs / 1000}s, whole answer within {ASSISTANT_LIMITS.totalTimeoutMs / 1000}s</li>
                  <li>Usage records hold metadata only (no message text) and are deleted after {ASSISTANT_LIMITS.usageRetentionDays} days</li>
                </ul>
              </Card>
            </div>

            <Card className="p-5">
              <h2 className="text-lg font-semibold">Last {u.days} days</h2>
              <div className="mt-3 grid grid-cols-1 gap-4 sm:grid-cols-4">
                <Stat label="Requests" value={total} />
                <Stat label="Answered" value={count("OK")} />
                <Stat label="Failure rate" value={total ? `${Math.round((failed / total) * 100)}%` : "—"} />
                <Stat label="Avg. answer time" value={u.latency._avg.latencyMs ? `${(u.latency._avg.latencyMs / 1000).toFixed(1)}s` : "—"} />
              </div>
              <table className="mt-5 w-full max-w-xl text-sm">
                <thead className="text-left text-ink-4"><tr><th className="py-1.5 font-normal">Outcome</th><th className="text-right font-normal">Count</th></tr></thead>
                <tbody className="divide-y divide-line">
                  {OUTCOMES.map(([k, label]) => <tr key={k}><td className="py-1.5">{label}</td><td className="text-right tabular-nums">{count(k)}</td></tr>)}
                </tbody>
              </table>
              {u.byRole.length > 0 && (
                <p className="mt-3 text-[13px] text-ink-4">By role: {u.byRole.map((r) => `${r.role.toLowerCase().replaceAll("_", " ")} ${r._count._all}`).join(" · ")}</p>
              )}
            </Card>

            <Card className="p-5">
              <h2 className="text-lg font-semibold">Recent hand-offs to support</h2>
              {u.escalations.length === 0 ? <p className="mt-2 text-sm text-ink-4">None yet.</p> : (
                <ul className="mt-3 divide-y divide-line text-sm">
                  {u.escalations.map((t) => (
                    <li key={t.id} className="flex items-center justify-between gap-3 py-2">
                      <span>{t.subject}</span>
                      <span className="text-ink-4">{t.status.toLowerCase()} · {formatDate(t.createdAt, true)}</span>
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-3 text-[13px] text-ink-4">Handle these in <Link href="/admin/support" className="underline">Support</Link>.</p>
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}

function Stat({ label, value }: { label: string; value: string | number }) {
  return (
    <div className="rounded-xl bg-paper-2 p-3">
      <p className="text-[12px] text-ink-4">{label}</p>
      <p className="mt-1 font-display text-2xl tabular-nums">{value}</p>
    </div>
  );
}

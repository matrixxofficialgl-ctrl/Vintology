import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { EmailHeader, EmailStatus } from "@/components/admin/email-header";
import { EMAIL_TABS, emailInbox, emailTab, type EmailTab } from "@/server/services/email-support";
import { EMAIL_CATEGORIES, EMAIL_CATEGORY_KEYS, isEmailCategory, NO_REPLY_REASON, REPLY_STATUS, type NoReplyReason, type ReplyStatus } from "@/domain/email-support";
import { isOverdue, PRIORITY_LABEL, STAFF_STATUS_LABEL, STATUS_TONE, TICKET_PRIORITIES, type TicketPriority } from "@/domain/support";
import { Pager } from "@/components/ui/pager";
import { Badge, ButtonLink, EmptyState, Input, Select, buttonClass } from "@/components/ui/primitives";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Email support", robots: { index: false } };

type Params = { tab?: string; q?: string; category?: string; priority?: string; assignee?: string; page?: string };

export default function Page({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <Gate path="/admin/email" permission="support.handle">
      {async (actor) => {
        const { page, tab: wanted, ...f } = await searchParams;
        const tab = emailTab(wanted);
        const d = await emailInbox(actor, { ...f, tab, page: Number(page) });
        const filtered = Object.values(f).some(Boolean);
        return (
          <>
            <EmailHeader current="/admin/email" />
            <EmailStatus settings={d.settings} lastReceivedAt={d.lastReceivedAt} />

            <nav aria-label="Which emails" className="mb-4 flex flex-wrap gap-2">
              {(Object.keys(EMAIL_TABS) as EmailTab[]).map((t) => (
                <Link key={t} href={`/admin/email?tab=${t}`} aria-current={t === tab ? "page" : undefined} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm", t === tab ? "bg-gold-wash font-semibold text-gold-ink ring-1 ring-gold/40" : "text-ink-2 hover:bg-paper-2")}>
                  {EMAIL_TABS[t].label}
                  {!!d.counts[t] && <span className={cn("rounded-full px-1.5 text-[12px] tabular-nums", t === "failed" ? "bg-danger text-white" : "bg-ink/10")}>{d.counts[t]}</span>}
                </Link>
              ))}
            </nav>

            <form role="search" className="card mb-6 grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
              <input type="hidden" name="tab" value={tab} />
              <Input type="search" name="q" defaultValue={f.q} aria-label="Search emails" placeholder="Sender, subject or words" maxLength={80} className="sm:col-span-2" />
              <Select name="category" defaultValue={f.category ?? ""} aria-label="Topic">
                <option value="">Any topic</option>
                {EMAIL_CATEGORY_KEYS.map((c) => <option key={c} value={c}>{EMAIL_CATEGORIES[c].label}</option>)}
              </Select>
              <Select name="priority" defaultValue={f.priority ?? ""} aria-label="Priority">
                <option value="">Any priority</option>
                {TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </Select>
              <Select name="assignee" defaultValue={f.assignee ?? ""} aria-label="Assigned to">
                <option value="">Anyone</option>
                <option value="me">Assigned to me</option>
                <option value="none">Unassigned</option>
              </Select>
              <button className={buttonClass("primary", "md", "min-h-11 sm:col-span-2 lg:col-span-1 lg:col-start-5")}>Filter</button>
            </form>

            {d.rows.length === 0 ? (
              <EmptyState title={filtered ? "No matching emails" : `Nothing in ${EMAIL_TABS[tab].label.toLowerCase()}`} description={filtered ? "Try fewer filters." : "Emails appear here as they arrive."} action={filtered ? <ButtonLink href={`/admin/email?tab=${tab}`} variant="outline">Clear filters</ButtonLink> : undefined} />
            ) : (
              <ul className="card divide-y divide-line overflow-hidden">
                {d.rows.map(({ ticket: t, ...c }) => {
                  const last = c.emails[0];
                  const reply = c.replies[0];
                  const status = reply && REPLY_STATUS[reply.status as ReplyStatus];
                  return (
                    <li key={t.id}>
                      <Link href={`/admin/email/${t.id}`} className="grid grid-cols-1 gap-2 px-4 py-4 transition hover:bg-paper-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-6 lg:px-5">
                        <span className="min-w-0">
                          <span dir="auto" className="block break-words font-medium">{t.subject}</span>
                          <span className="block text-[13px] text-ink-3 [overflow-wrap:anywhere]"><bdi>{t.contactName}</bdi>, {t.contactEmail}</span>
                          <span className="block break-words text-[13px] text-ink-3">
                            {last?.status === "NEW" ? "Not read by the AI yet" : last?.noReplyReason ? NO_REPLY_REASON[last.noReplyReason as NoReplyReason] : isEmailCategory(c.category) ? EMAIL_CATEGORIES[c.category].label : c.category}
                            {`, ${t.assignee ? `with ${t.assignee.name}` : "unassigned"}`}
                          </span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2 lg:max-w-sm lg:justify-end">
                          {(t.priority === "URGENT" || t.priority === "HIGH") && <Badge tone={t.priority === "URGENT" ? "danger" : "gold"}>{PRIORITY_LABEL[t.priority as TicketPriority]}</Badge>}
                          {c.escalatedReason && <Badge tone="danger">Escalated</Badge>}
                          {isOverdue(t) && <Badge tone="danger">Overdue</Badge>}
                          {status && reply.status !== "REPLACED" && <Badge tone={status.tone}>{reply.automatic && reply.status === "SENT" ? "Sent automatically" : status.label}</Badge>}
                          <Badge tone={STATUS_TONE[t.status]}>{STAFF_STATUS_LABEL[t.status]}</Badge>
                          <span className="text-[13px] text-ink-3">{last && timeAgo(last.receivedAt)}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            <Pager path="/admin/email" page={d.page} pages={d.pages} params={{ ...f, tab }} />
          </>
        );
      }}
    </Gate>
  );
}

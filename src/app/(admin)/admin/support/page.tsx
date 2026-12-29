import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { ticketQueue, ticketStats } from "@/server/services/support";
import { Pager } from "@/components/ui/pager";
import { Badge, ButtonLink, EmptyState, Input, PageHeader, Select, StatCard, buttonClass } from "@/components/ui/primitives";
import { CHAT_SOURCE, EMAIL_SOURCE, ENQUIRY_SOURCES, isEnquirySource, isOverdue, PRIORITY_LABEL, STAFF_STATUS_LABEL, STATUS_TONE, staffTicketPath, TICKET_CATEGORIES, TICKET_PRIORITIES, TICKET_STATUSES, ticketCustomer, type TicketPriority } from "@/domain/support";
import { timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Support desk", robots: { index: false } };

type Params = { status?: string; priority?: string; category?: string; assignee?: string; source?: string; q?: string; page?: string };

export default function Page({ searchParams }: { searchParams: Promise<Params> }) {
  return (
    <Gate path="/admin/support" permission="support.handle">
      {async (actor) => {
        const { page: pageParam, ...f } = await searchParams;
        const [queue, stats] = await Promise.all([ticketQueue(actor, { ...f, page: Number(pageParam) }), ticketStats(actor)]);
        const filtered = Object.values(f).some(Boolean);
        const median = stats.medianFirstResponseHours;
        return (
          <>
            <PageHeader title="Support desk" description="Customers who have waited longest come first." />
            <div className="mb-6 grid grid-cols-2 gap-3 xl:grid-cols-4">
              <StatCard label="Needs reply" value={stats.needsReply} hint={stats.waitedOverADay ? `${stats.waitedOverADay} waiting over 24 h` : "None waiting over 24 h"} tone={stats.waitedOverADay ? "danger" : undefined} />
              <StatCard label="Urgent" value={stats.urgent} tone={stats.urgent ? "danger" : undefined} />
              <StatCard label="Unassigned" value={stats.unassigned} hint={`${stats.mine} assigned to you`} />
              <StatCard label="First reply" value={median === null ? "–" : median < 1 ? "< 1 h" : `${Math.round(median)} h`} hint="Median, last 30 days" />
            </div>

            <form role="search" className="card mb-6 grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-4">
              <Input type="search" name="q" defaultValue={f.q} aria-label="Search tickets" placeholder="Subject, customer or order" maxLength={80} className="lg:col-span-2" />
              <Select name="status" defaultValue={f.status ?? ""} aria-label="Status">
                <option value="">Still open</option>
                {TICKET_STATUSES.map((s) => <option key={s} value={s}>{STAFF_STATUS_LABEL[s]}</option>)}
                <option value="ALL">All tickets</option>
              </Select>
              <Select name="priority" defaultValue={f.priority ?? ""} aria-label="Priority">
                <option value="">Any priority</option>
                {TICKET_PRIORITIES.map((p) => <option key={p} value={p}>{PRIORITY_LABEL[p]}</option>)}
              </Select>
              <Select name="category" defaultValue={f.category ?? ""} aria-label="Topic">
                <option value="">Any topic</option>
                {TICKET_CATEGORIES.map((c) => <option key={c}>{c}</option>)}
              </Select>
              <Select name="source" defaultValue={f.source ?? ""} aria-label="Website">
                <option value="">All websites</option>
                <option value="VINTOLOGY">Vintology</option>
                <option value={EMAIL_SOURCE}>Vintology emails</option>
                <option value={CHAT_SOURCE}>Live chats</option>
                {Object.entries(ENQUIRY_SOURCES).map(([k, s]) => <option key={k} value={k}>{s.label}</option>)}
              </Select>
              <Select name="assignee" defaultValue={f.assignee ?? ""} aria-label="Assigned to">
                <option value="">Anyone</option>
                <option value="me">Assigned to me</option>
                <option value="none">Unassigned</option>
              </Select>
              <button className={buttonClass("primary", "md", "min-h-11")}>Filter</button>
            </form>

            {queue.rows.length === 0 ? (
              <EmptyState title={filtered ? "No matching tickets" : "All caught up"} description={filtered ? "Try fewer filters." : "New customer requests will appear here."} action={filtered ? <ButtonLink href="/admin/support" variant="outline">Clear filters</ButtonLink> : undefined} />
            ) : (
              <ul className="card divide-y divide-line overflow-hidden">
                {queue.rows.map((t) => (
                  <li key={t.id}>
                    <Link href={staffTicketPath(t)} className="grid grid-cols-1 gap-2 px-4 py-4 transition hover:bg-paper-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-6 sm:px-5">
                      <span className="min-w-0">
                        <span className="block break-words font-medium">{t.subject}</span>
                        <span className="block break-words text-[13px] text-ink-3">
                          {ticketCustomer(t)} · {isEnquirySource(t.source) ? `${ENQUIRY_SOURCES[t.source].label} enquiry` : t.category} · {t.assignee ? t.assignee.name : "Unassigned"}
                          {t._count.notes > 0 && ` · ${t._count.notes} ${t._count.notes === 1 ? "note" : "notes"}`}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2 sm:justify-end">
                        {(t.priority === "URGENT" || t.priority === "HIGH") && <Badge tone={t.priority === "URGENT" ? "danger" : "gold"}>{PRIORITY_LABEL[t.priority as TicketPriority]}</Badge>}
                        {t.source === EMAIL_SOURCE && <Badge>Email</Badge>}
                        {t.source === CHAT_SOURCE && <Badge>Live chat</Badge>}
                        {isOverdue(t) && <Badge tone="danger">Overdue</Badge>}
                        <Badge tone={STATUS_TONE[t.status]}>{STAFF_STATUS_LABEL[t.status]}</Badge>
                        <span className="text-[13px] text-ink-3">{t.waitingSince ? `waiting ${timeAgo(t.waitingSince).replace(" ago", "")}` : `updated ${timeAgo(t.updatedAt)}`}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
            <Pager path="/admin/support" page={queue.page} pages={queue.pages} params={f} />
          </>
        );
      }}
    </Gate>
  );
}

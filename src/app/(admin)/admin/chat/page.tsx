import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { ChatHeader } from "@/components/admin/chat-header";
import { chatCounts, chatList } from "@/server/services/live-chat-staff";
import { chatSettings } from "@/server/services/live-chat";
import { CHAT_MODES, CHAT_TABS, CHAT_TOPICS, chatTab, isChatTopic, type ChatMode, type ChatTab } from "@/domain/live-chat";
import { PRIORITY_LABEL, STAFF_STATUS_LABEL, STATUS_TONE, ticketCustomer, type TicketPriority } from "@/domain/support";
import { Pager } from "@/components/ui/pager";
import { Badge, ButtonLink, EmptyState, Input, buttonClass } from "@/components/ui/primitives";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Live chat", robots: { index: false } };

export default function Page({ searchParams }: { searchParams: Promise<{ tab?: string; q?: string; page?: string }> }) {
  return (
    <Gate path="/admin/chat" permission="support.handle">
      {async (actor) => {
        const { tab: wanted, q, page } = await searchParams;
        const tab = chatTab(wanted);
        const [d, counts, settings] = await Promise.all([chatList(actor, tab, q, Number(page)), chatCounts(actor), chatSettings()]);
        return (
          <>
            <ChatHeader actor={actor} current="/admin/chat" />
            {!settings.enabled && <p role="note" className="mb-6 rounded-xl border border-gold/30 bg-gold-wash p-4 text-[15px]">The live chat is switched off, so customers see the AI assistant without your team. A Super Admin can switch it on under Settings and Muse.</p>}
            <nav aria-label="Which chats" className="mb-4 flex flex-wrap gap-2">
              {(Object.keys(CHAT_TABS) as ChatTab[]).map((t) => {
                const n = t === "resolved" ? 0 : counts[t];
                return (
                  <Link key={t} href={`/admin/chat?tab=${t}`} aria-current={t === tab ? "page" : undefined} className={cn("inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-sm", t === tab ? "bg-gold-wash font-semibold text-gold-ink ring-1 ring-gold/40" : "text-ink-2 hover:bg-paper-2")}>
                    {CHAT_TABS[t]}
                    {n > 0 && <span className={cn("rounded-full px-1.5 text-[12px] tabular-nums", t === "waiting" ? "bg-danger text-white" : "bg-ink/10")}>{n}</span>}
                  </Link>
                );
              })}
            </nav>
            <form role="search" className="mb-6 flex max-w-xl gap-3">
              <input type="hidden" name="tab" value={tab} />
              <Input type="search" name="q" defaultValue={q} aria-label="Search chats" placeholder="Name, chat number, subject or tag" maxLength={80} className="min-w-0" />
              <button className={buttonClass("outline", "md", "min-h-11")}>Search</button>
            </form>
            {d.rows.length === 0 ? (
              <EmptyState title={q ? "No matching chats" : `Nothing under “${CHAT_TABS[tab]}”`} description={q ? "Try another word." : "Chats appear here as customers write."} action={q ? <ButtonLink href={`/admin/chat?tab=${tab}`} variant="outline">Clear search</ButtonLink> : undefined} />
            ) : (
              <ul className="card divide-y divide-line overflow-hidden">
                {d.rows.map((t) => {
                  const c = t.liveChat!;
                  const open = t.status === "OPEN" || t.status === "PENDING";
                  return (
                    <li key={t.id}>
                      <Link href={`/admin/chat/${t.id}`} className="grid grid-cols-1 gap-2 px-4 py-4 transition hover:bg-paper-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center lg:gap-6 lg:px-5">
                        <span className="min-w-0">
                          <span dir="auto" className="block break-words font-medium">{t.subject}</span>
                          <span className="block text-[13px] text-ink-3 [overflow-wrap:anywhere]"><bdi>{ticketCustomer(t)}</bdi>{t.userId ? ", has an account" : ticketCustomer(t) === "Guest" ? "" : ", guest"}, {c.reference}</span>
                          <span className="block text-[13px] text-ink-3">{isChatTopic(c.topic) ? CHAT_TOPICS[c.topic] : c.topic}{t.assignee ? `, with ${t.assignee.name}` : ""}{c.tags.length > 0 && `, ${c.tags.join(", ")}`}</span>
                        </span>
                        <span className="flex flex-wrap items-center gap-2 lg:max-w-sm lg:justify-end">
                          {(t.priority === "URGENT" || t.priority === "HIGH") && <Badge tone={t.priority === "URGENT" ? "danger" : "gold"}>{PRIORITY_LABEL[t.priority as TicketPriority]}</Badge>}
                          {c.escalatedAt && <Badge tone="danger">Escalated</Badge>}
                          {open ? <Badge tone={c.mode === "WAITING" ? "warning" : c.mode === "HUMAN" ? "info" : "neutral"}>{CHAT_MODES[c.mode as ChatMode]}</Badge> : <Badge tone={STATUS_TONE[t.status]}>{STAFF_STATUS_LABEL[t.status]}</Badge>}
                          <span className="text-[13px] text-ink-3">{timeAgo(c.lastCustomerAt)}</span>
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
            <Pager path="/admin/chat" page={d.page} pages={d.pages} params={{ tab, q }} />
          </>
        );
      }}
    </Gate>
  );
}

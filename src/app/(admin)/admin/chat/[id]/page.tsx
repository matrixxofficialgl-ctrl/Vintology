import type { Metadata } from "next";
import { notFound } from "next/navigation";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { can } from "@/server/auth/actor";
import { AppError } from "@/server/errors";
import { agentState, chatDetail, myPresence } from "@/server/services/live-chat-staff";
import { supportNoteAction } from "@/app/actions/admin";
import { chatEscalateAction, chatLabelAction, chatResumeAiAction, chatStatusAction, chatTakeAction, chatTransferAction, museDraftAction } from "@/app/actions/chat";
import { ChatConversation } from "@/components/admin/chat-conversation";
import { ChatDesk } from "@/components/admin/chat-desk";
import { SimpleForm } from "@/components/ui/simple-form";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, ButtonLink, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { CHAT_EVENTS, CHAT_MODES, CHAT_TEMPLATES, CHAT_TOPIC_KEYS, CHAT_TOPICS, chatLanguage, type ChatEventType, type ChatMode } from "@/domain/live-chat";
import { PRIORITY_LABEL, STAFF_STATUS_LABEL, STATUS_TONE, staffTicketPath, TICKET_PRIORITIES } from "@/domain/support";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Chat", robots: { index: false } };

const summary = "inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-gold-ink hover:underline";
const LANGUAGE = { EN: "English", UR: "Urdu", ROMAN_UR: "Roman Urdu" };
const RESOLVED_BY: Record<string, string> = { AI: "The AI, confirmed by the customer or an agent", HUMAN: "A person" };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Gate path="/admin/chat" permission="support.handle">
      {async (actor) => {
        const { id } = await params;
        const loaded = await Promise.all([chatDetail(actor, id), agentState(actor, id), myPresence(actor)]).catch((e: unknown) => {
          if (e instanceof AppError && e.code !== "NOT_FOUND") return e.message; // for example the agent's own chat
          if (e instanceof AppError) notFound();
          throw e;
        });
        if (typeof loaded === "string") return <EmptyState title="You can't open this chat" description={loaded} action={<ButtonLink href="/admin/chat" variant="outline">All chats</ButtonLink>} />;
        const [t, state, available] = loaded;
        const c = t.chat;
        const open = t.status === "OPEN" || t.status === "PENDING";
        const language = chatLanguage(c.language);
        const fields = { id: t.id };
        const mayTake = open && !(c.mode === "HUMAN" && t.mine) && (c.mode !== "HUMAN" || !t.assignee || can(actor, "admin.dashboard"));
        return (
          <>
            <PageHeader
              eyebrow={<Link href="/admin/chat" className="inline-flex min-h-11 items-center hover:underline">← Live chat</Link>}
              title={<bdi className="[overflow-wrap:anywhere]">{t.customer}</bdi>}
              description={`Chat ${c.reference}, started ${formatDate(t.createdAt, true)}`}
              actions={<>{c.escalatedAt && <Badge tone="danger">Escalated</Badge>}{open && <Badge tone={c.mode === "WAITING" ? "warning" : c.mode === "HUMAN" ? "info" : "neutral"}>{CHAT_MODES[c.mode as ChatMode]}</Badge>}<Badge tone={STATUS_TONE[t.status]}>{STAFF_STATUS_LABEL[t.status]}</Badge></>}
            />
            <ChatDesk available={available} />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_360px]">
              <div className="min-w-0 space-y-6">
                <div className="flex flex-wrap gap-2">
                  {mayTake && <ActionButton action={chatTakeAction} fields={fields} variant="primary" size="md">Take over</ActionButton>}
                  {open && t.mine && c.mode === "HUMAN" && <ActionButton action={chatResumeAiAction} fields={fields} size="md">Give back to the AI</ActionButton>}
                  {open && c.lastReplyAt && <ActionButton action={chatStatusAction} fields={{ ...fields, status: "RESOLVED" }} size="md">Mark resolved</ActionButton>}
                  {open && t.mayClose && <ActionButton action={chatStatusAction} fields={{ ...fields, status: "CLOSED" }} size="md" confirm="Close this chat without counting it as resolved? The customer can't write in it anymore.">Close</ActionButton>}
                  {!open && (t.status === "RESOLVED" || t.mayClose) && <ActionButton action={chatStatusAction} fields={{ ...fields, status: "OPEN" }} size="md">Reopen</ActionButton>}
                </div>
                {(c.handoverReason || c.aiSummary) && (
                  <Card className="p-5 text-[15px]">
                    <h2 className="mb-1 text-xl font-semibold">Why a person is needed</h2>
                    <p>{c.handoverReason ?? "Not handed over"}.</p>
                    {c.aiSummary && <><h3 className="mb-1 mt-3 font-semibold">Summary by the AI</h3><p dir="auto" className="whitespace-pre-line break-words text-ink-2">{c.aiSummary}</p></>}
                  </Card>
                )}
                <ChatConversation key={t.id} initial={state} customer={t.customer} templates={Object.values(CHAT_TEMPLATES).map((x) => ({ label: x.label, body: x.body[language] }))} />
                {t.drafts.map((d) => (
                  <Card key={d.id} className="p-5">
                    <div className="mb-2 flex flex-wrap items-center gap-2"><h2 className="text-xl font-semibold">Reply prepared by {d.by}</h2><Badge tone={d.status === "APPROVED" ? "success" : "warning"}>{d.status === "APPROVED" ? "Approved, not sent yet" : "Needs approval"}</Badge></div>
                    <p dir="auto" className="whitespace-pre-line break-words text-[15px]">{d.body}</p>
                    {d.problems.length > 0 && <div className="mt-3 rounded-xl bg-paper-2 p-3 text-sm"><p className="font-medium">Check before approving. This reply:</p><ul className="mt-1 list-disc pl-5">{d.problems.map((p) => <li key={p}>{p}</li>)}</ul></div>}
                    {d.status === "PENDING" && <div className="mt-3 flex flex-wrap gap-2"><ActionButton action={museDraftAction} fields={{ id: d.id, approve: "1" }} variant="primary" size="md">Approve this text</ActionButton><ActionButton action={museDraftAction} fields={{ id: d.id, approve: "0" }} size="md">Reject</ActionButton></div>}
                  </Card>
                ))}
              </div>

              <aside className="min-w-0 space-y-6">
                <Card className="p-5">
                  <h2 className="mb-3 text-xl font-semibold">Manage</h2>
                  <SimpleForm key={`${t.priority}-${c.topic}-${c.tags}`} action={chatLabelAction} hidden={fields} columns={1} submit="Save" fields={[
                    { name: "priority", label: "Priority", type: "select", required: true, defaultValue: t.priority, options: TICKET_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] })) },
                    { name: "topic", label: "Topic", type: "select", required: true, defaultValue: c.topic, options: CHAT_TOPIC_KEYS.map((k) => ({ value: k, label: CHAT_TOPICS[k] })) },
                    { name: "tags", label: "Tags", defaultValue: c.tags.join(", "), maxLength: 200, hint: "Separate them with commas." },
                  ]} />
                  {open && (
                    <>
                      <details className="mt-2">
                        <summary className={summary}>Transfer to a colleague</summary>
                        <SimpleForm action={chatTransferAction} hidden={fields} columns={1} submit="Transfer" className="mt-2" fields={[
                          { name: "toId", label: "Colleague", type: "select", required: true, defaultValue: "", options: [{ value: "", label: "Choose" }, ...t.agents.filter((a) => a.id !== t.assignee?.id).map((a) => ({ value: a.id, label: `${a.name}, ${a.online ? "online" : "offline"}, ${a.openChats} open` }))] },
                          { name: "note", label: "Note for them", maxLength: 300 },
                        ]} />
                      </details>
                      <details>
                        <summary className={summary}>Escalate to a supervisor</summary>
                        <SimpleForm action={chatEscalateAction} hidden={fields} columns={1} submit="Escalate" resetOnSuccess className="mt-2" fields={[{ name: "reason", label: "Why", required: true, maxLength: 300 }]} />
                      </details>
                    </>
                  )}
                </Card>

                <Card className="p-5">
                  <h2 className="mb-3 text-xl font-semibold">About this chat</h2>
                  <dl className="grid grid-cols-1 gap-3 text-sm sm:grid-cols-2 xl:grid-cols-1">
                    <Fact label="Customer">
                      {t.account ? <>{t.account.name}, account since {formatDate(t.account.createdAt)}</> : <>Guest<span className="block">{t.guestEmail ?? "No email given"}</span></>}
                      {t.account?.vendorMemberships.map(({ vendor: v }) => <span key={v.id} className="block">{can(actor, "vendor.approve") ? <Link href={`/admin/vendors/${v.id}`} className="underline underline-offset-4">{v.store?.name ?? "Seller"}</Link> : (v.store?.name ?? "Seller")}, {v.status.toLowerCase().replaceAll("_", " ")}</span>)}
                    </Fact>
                    <Fact label="With">{t.assignee?.name ?? "Nobody yet"}</Fact>
                    <Fact label="Language">{c.language ? LANGUAGE[language] : null}</Fact>
                    <Fact label="Last message by the customer">{formatDate(c.lastCustomerAt, true)}</Fact>
                    <Fact label="Last answer">{c.lastReplyAt ? formatDate(c.lastReplyAt, true) : "None yet"}</Fact>
                    <Fact label="First answer by a person">{t.firstResponseAt ? formatDate(t.firstResponseAt, true) : "None yet"}</Fact>
                    {t.resolvedAt && <Fact label="Ended">{formatDate(t.resolvedAt, true)}</Fact>}
                    {t.status === "RESOLVED" && <Fact label="Resolved by">{c.resolvedBy && RESOLVED_BY[c.resolvedBy]}</Fact>}
                    {c.escalatedReason && <Fact label="Escalated because"><span dir="auto">{c.escalatedReason}</span></Fact>}
                    {c.rating && <Fact label="Customer's rating">{c.rating} of 5</Fact>}
                  </dl>
                  {t.earlier.length > 0 && (
                    <><h3 className="mb-1 mt-4 border-t border-line pt-4 text-sm font-semibold">Earlier requests</h3>
                      <ul className="text-sm">{t.earlier.map((e) => <li key={e.id}><Link href={staffTicketPath(e)} className="inline-flex min-h-11 items-center underline underline-offset-4"><span dir="auto" className="line-clamp-2">{e.subject}</span></Link></li>)}</ul></>
                  )}
                </Card>

                <Card className="p-5">
                  <h2 className="text-xl font-semibold">Staff notes</h2>
                  <p className="mb-3 text-[13px] text-ink-3">Only staff can see these.</p>
                  {t.notes.length > 0 && (
                    <ul className="mb-4 space-y-3">
                      {t.notes.map((n) => (
                        <li key={n.id} className="rounded-xl bg-paper-2 p-3 text-sm">
                          <p className="mb-1 text-[12px] text-ink-3">{n.author.name}, {formatDate(n.createdAt, true)}</p>
                          <p dir="auto" className="whitespace-pre-line break-words">{n.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  <SimpleForm action={supportNoteAction} hidden={{ ticketId: t.id }} columns={1} resetOnSuccess submit="Add note" fields={[{ name: "body", label: "New note", type: "textarea", rows: 3, required: true, maxLength: 4000 }]} />
                </Card>

                <Card className="p-5">
                  <details>
                    <summary className={summary}>History of this chat</summary>
                    <ol className="space-y-2 text-sm">
                      {t.events.map((e) => (
                        <li key={e.id}>
                          {CHAT_EVENTS[e.type as ChatEventType] ?? e.type}{e.target && e.target !== e.actor && `: ${e.target}`}
                          <span className="block text-[13px] text-ink-3">{e.actor ? `${e.actor}, ` : ""}{formatDate(e.at, true)}{e.detail && <span dir="auto">, {e.detail}</span>}</span>
                        </li>
                      ))}
                    </ol>
                  </details>
                </Card>
              </aside>
            </div>
          </>
        );
      }}
    </Gate>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="min-w-0"><dt className="text-ink-4">{label}</dt><dd className="[overflow-wrap:anywhere]">{children ?? "Not known yet"}</dd></div>;
}

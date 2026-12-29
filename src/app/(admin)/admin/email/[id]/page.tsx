import type { Metadata } from "next";
import { Paperclip } from "lucide-react";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { getEmailCase } from "@/server/services/email-support";
import type { StoredAttachment } from "@/server/services/email-inbox";
import { supportAgents } from "@/server/services/support";
import { orNotFound } from "@/server/page-helpers";
import { can } from "@/server/auth/actor";
import { supportNoteAction, supportUpdateAction } from "@/app/actions/admin";
import { emailCategoryAction, emailEscalateAction, emailRejectAction } from "@/app/actions/email";
import { EmailReplyForm } from "@/components/admin/email-reply-form";
import { SimpleForm } from "@/components/ui/simple-form";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { EMAIL_CATEGORIES, EMAIL_CATEGORY_KEYS, isEmailCategory, LANGUAGES, NO_REPLY_REASON, REPLY_STATUS, type EmailLanguage, type NoReplyReason, type ReplyStatus } from "@/domain/email-support";
import { isOverdue, PRIORITY_LABEL, STAFF_STATUS_LABEL, STATUS_TONE, TICKET_PRIORITIES, TICKET_STATUSES } from "@/domain/support";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Email", robots: { index: false } };

type Case = Awaited<ReturnType<typeof getEmailCase>>;
const summary = "inline-flex min-h-11 cursor-pointer items-center text-sm font-medium text-gold-ink hover:underline";
const word = (v: string | null) => (v ? v[0] + v.slice(1).toLowerCase() : null);
const ACTIONS: Record<string, string> = {
  "email.draft": "Read by the assistant", "email.auto_reply": "Answered automatically", "email.spam": "Marked as spam by the AI", "email.sent": "Reply sent", "email.failed": "Sending failed", "email.approve": "Reply approved",
  "email.edit": "Reply edited", "email.reject": "Reply rejected", "email.escalate": "Escalated", "email.category": "Topic checked", "support.update": "Case updated", "support.note": "Note added",
};

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Gate path="/admin/email" permission="support.handle">
      {async (actor) => {
        const { id } = await params;
        const [c, agents] = await Promise.all([orNotFound(getEmailCase(actor, id)), supportAgents(actor)]);
        const t = c.ticket;
        const drafts = c.replies.filter((r) => r.status === "DRAFT" || r.status === "FAILED");
        const seen = c.emails.find((e) => !e.noReplyReason)?.id;
        const closed = t.status === "CLOSED";
        return (
          <>
            <PageHeader
              eyebrow={<Link href="/admin/email" className="inline-flex min-h-11 items-center hover:underline">← Email support</Link>}
              title={<span dir="auto" className="[overflow-wrap:anywhere]">{t.subject}</span>}
              description={`Case ${t.externalRef}, opened ${formatDate(t.createdAt, true)}`}
              actions={<>{isOverdue(t) && <Badge tone="danger">Overdue</Badge>}<Badge tone={STATUS_TONE[t.status]}>{STAFF_STATUS_LABEL[t.status]}</Badge></>}
            />
            {c.escalatedReason && <p role="note" className="mb-6 rounded-xl border border-danger/30 bg-danger/5 p-4 text-[15px]"><strong className="font-semibold">A person has to answer this.</strong> {c.escalatedReason}.</p>}
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
              <div className="min-w-0 space-y-6">
                <Conversation c={c} />
                {c.isOwn ? (
                  <Card className="p-5 text-[15px] text-ink-3">This is your own email, so another team member has to handle it.</Card>
                ) : closed ? (
                  <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <p className="text-[15px] text-ink-3">This case is closed.</p>
                    <ActionButton action={supportUpdateAction} fields={{ ticketId: t.id, status: "OPEN" }} size="md">Reopen</ActionButton>
                  </Card>
                ) : (
                  <>
                    {drafts.map((r) => (
                      <Card key={`${r.id}-${r.updatedAt.getTime()}`} className="p-5">
                        <div className="mb-3 flex flex-wrap items-center gap-2">
                          <h2 className="mr-1 text-xl font-semibold">{r.status === "FAILED" ? "This reply wasn't sent" : r.kind === "AI" ? "Suggested by the AI" : r.kind === "TEMPLATE" ? "Suggested standard reply" : "Your team's draft"}</h2>
                          <Badge tone={REPLY_STATUS[r.status as ReplyStatus].tone}>{REPLY_STATUS[r.status as ReplyStatus].label}</Badge>
                        </div>
                        {r.lastError && <p className="mb-3 text-sm text-danger">{r.lastError}.</p>}
                        {r.problems.length > 0 && (
                          <div className="mb-3 rounded-xl bg-paper-2 p-3 text-sm">
                            <p className="font-medium">{r.kind === "TEMPLATE" ? "The AI's own reply was held back because it:" : "Check before sending. This reply:"}</p>
                            <ul className="mt-1 list-disc pl-5">{r.problems.map((p) => <li key={p}>{p}</li>)}</ul>
                            {r.kind === "TEMPLATE" && r.aiBody && <details><summary className={summary}>Show what the AI wrote</summary><p dir="auto" className="whitespace-pre-line break-words text-ink-3">{r.aiBody}</p></details>}
                          </div>
                        )}
                        <EmailReplyForm ticketId={t.id} replyId={r.id} seenEmailId={seen} body={r.body} to={t.contactEmail!} />
                        <div className="mt-3"><ActionButton action={emailRejectAction} fields={{ ticketId: t.id, replyId: r.id }} variant="ghost" size="md">Reject this reply</ActionButton></div>
                      </Card>
                    ))}
                    <Card className="p-5">
                      {drafts.length ? (
                        <details><summary className={summary}>Write a different reply</summary><div className="mt-2"><EmailReplyForm ticketId={t.id} seenEmailId={seen} to={t.contactEmail!} /></div></details>
                      ) : (
                        <><h2 className="mb-3 text-xl font-semibold">Write a reply</h2><EmailReplyForm ticketId={t.id} seenEmailId={seen} to={t.contactEmail!} /></>
                      )}
                    </Card>
                  </>
                )}
              </div>

              <aside className="min-w-0 space-y-6">
                {!c.isOwn && (
                  <Card className="p-5">
                    <h2 className="mb-3 text-xl font-semibold">Manage</h2>
                    <div className="mb-4 flex flex-wrap gap-2">
                      {(t.status === "OPEN" || t.status === "PENDING") && <ActionButton action={supportUpdateAction} fields={{ ticketId: t.id, status: "RESOLVED" }} size="md">Mark resolved</ActionButton>}
                      {t.status === "RESOLVED" && <ActionButton action={supportUpdateAction} fields={{ ticketId: t.id, status: "OPEN" }} size="md">Reopen</ActionButton>}
                      {t.assigneeId !== actor.userId && <ActionButton action={supportUpdateAction} fields={{ ticketId: t.id, assigneeId: actor.userId }} size="md">Assign to me</ActionButton>}
                    </div>
                    <SimpleForm key={`${t.status}-${t.priority}-${t.assigneeId}`} action={supportUpdateAction} hidden={{ ticketId: t.id }} columns={1} submit="Save changes" fields={[
                      { name: "status", label: "Status", type: "select", required: true, defaultValue: t.status, options: TICKET_STATUSES.map((s) => ({ value: s, label: STAFF_STATUS_LABEL[s] })) },
                      { name: "priority", label: "Priority", type: "select", required: true, defaultValue: t.priority, options: TICKET_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] })) },
                      { name: "assigneeId", label: "Assigned to", type: "select", defaultValue: t.assigneeId ?? "", options: [{ value: "", label: "Unassigned" }, ...agents.filter((a) => a.id !== c.customerId).map((a) => ({ value: a.id, label: a.name }))] },
                    ]} />
                    <details className="mt-2">
                      <summary className={summary}>Escalate</summary>
                      <SimpleForm action={emailEscalateAction} hidden={{ ticketId: t.id }} columns={1} submit="Escalate" resetOnSuccess className="mt-2" fields={[{ name: "reason", label: "Why", required: true, maxLength: 200 }]} />
                    </details>
                  </Card>
                )}

                <Card className="p-5">
                  <h2 className="mb-3 text-xl font-semibold">About this email</h2>
                  <dl className="grid grid-cols-2 gap-3 text-sm xl:grid-cols-1">
                    <Fact label="Brand">Vintology ({c.mailbox})</Fact>
                    <Fact label="Sender"><bdi>{t.contactName}</bdi><br />{t.contactEmail}</Fact>
                    <Fact label="Sender type">{word(c.senderType)}</Fact>
                    <Fact label="Mood">{word(c.sentiment)}</Fact>
                    <Fact label="Language">{c.language && LANGUAGES[c.language as EmailLanguage]}</Fact>
                    <Fact label="What to do"><span dir="auto">{c.action}</span></Fact>
                    <Fact label="How sure the AI was">{c.confidence === null ? null : `${Math.round(c.confidence * 100)}%`}</Fact>
                    <Fact label="May be answered automatically">{isEmailCategory(c.category) && EMAIL_CATEGORIES[c.category].policy === "auto" && !c.escalatedReason ? "Yes, if switched on for this topic" : "No"}</Fact>
                    {c.customer && (
                      <Fact label="Vintology account">
                        {c.customer.name}, since {formatDate(c.customer.createdAt)}, {c.customer._count.orders} orders
                        {c.customer.vendorMemberships.map(({ vendor: v }) => <span key={v.id} className="block">{can(actor, "vendor.approve") ? <Link href={`/admin/vendors/${v.id}`} className="underline underline-offset-4">{v.store?.name ?? "Seller"}</Link> : (v.store?.name ?? "Seller")}, {v.status.toLowerCase().replaceAll("_", " ")}</span>)}
                      </Fact>
                    )}
                  </dl>
                  {!c.isOwn && (
                    <SimpleForm key={c.category} action={emailCategoryAction} hidden={{ ticketId: t.id }} columns={1} className="mt-4 border-t border-line pt-4" submit={c.reviewedCategory ? "Save topic" : "Confirm topic"} fields={[
                      { name: "category", label: "Topic", type: "select", required: true, defaultValue: c.category, options: EMAIL_CATEGORY_KEYS.map((k) => ({ value: k, label: EMAIL_CATEGORIES[k].label })), hint: c.reviewedCategory ? "Checked by a person." : "Chosen by the AI. Confirming or correcting it measures how accurate the AI is." },
                    ]} />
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
                  {!c.isOwn && <SimpleForm action={supportNoteAction} hidden={{ ticketId: t.id }} columns={1} resetOnSuccess submit="Add note" fields={[{ name: "body", label: "New note", type: "textarea", rows: 3, required: true, maxLength: 4000 }]} />}
                </Card>

                <Card className="p-5">
                  <details>
                    <summary className={summary}>History of this case</summary>
                    <ol className="space-y-2 text-sm">
                      {c.history.map((h) => <li key={h.id}>{ACTIONS[h.action] ?? h.action} <span className="text-ink-3">by {h.actor?.name ?? "the system"}, {formatDate(h.createdAt, true)}</span></li>)}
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

/** Everything received and sent, oldest first. Emails are shown as plain text only. */
function Conversation({ c }: { c: Case }) {
  const items = [
    ...c.emails.map((e) => ({ id: e.id, at: e.receivedAt, email: e, reply: null })),
    ...c.replies.filter((r) => ["QUEUED", "SENDING", "SENT"].includes(r.status)).map((r) => ({ id: r.id, at: r.sentAt ?? r.approvedAt ?? r.createdAt, email: null, reply: r })),
  ].sort((a, b) => a.at.getTime() - b.at.getTime());
  return (
    <ol className="space-y-4">
      {items.map(({ id, at, email, reply }) => (
        <li key={id} className={reply ? "flex justify-end" : "flex"}>
          <div className={`min-w-0 max-w-[96%] rounded-2xl border px-4 py-3 sm:max-w-[85%] ${reply ? "border-gold/30 bg-gold-wash" : "border-line bg-white"}`}>
            <p className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 text-[12px] text-ink-3">
              <span className="font-medium text-ink-2">{email ? <bdi>{email.fromName}</bdi> : reply!.automatic ? "Vintology, automatic" : (c.approver(reply!.approvedById) ?? "Vintology")}</span>
              <time dateTime={at.toISOString()}>{formatDate(at, true)}</time>
              {reply && <Badge tone={REPLY_STATUS[reply.status as ReplyStatus].tone}>{REPLY_STATUS[reply.status as ReplyStatus].label}</Badge>}
              {email && !email.verified && <Badge tone="warning">Sender not verified</Badge>}
            </p>
            <p dir="auto" className="whitespace-pre-line text-[15px] leading-6 [overflow-wrap:anywhere]">{email?.body ?? reply!.body}</p>
            {reply?.status === "QUEUED" && !c.isOwn && <div className="mt-3"><ActionButton action={emailRejectAction} fields={{ ticketId: c.ticketId, replyId: reply.id }} size="md">Don&apos;t send it</ActionButton></div>}
            {reply?.lastError && <p className="mt-2 text-sm text-danger">{reply.lastError}.</p>}
            {email && (email.attachments as StoredAttachment[]).length > 0 && (
              <ul className="mt-3 space-y-1 border-t border-line pt-2 text-[13px]">
                {(email.attachments as StoredAttachment[]).map((a, i) => (
                  <li key={i} className="flex flex-wrap items-center gap-x-2"><Paperclip className="h-3.5 w-3.5 shrink-0" aria-hidden /><bdi className="[overflow-wrap:anywhere]">{a.name}</bdi> <span className="text-ink-3">{Math.max(1, Math.round(a.size / 1024))} KB</span>{a.risky && <Badge tone="danger">Don&apos;t open</Badge>}</li>
                ))}
                <li className="text-ink-3">Files aren&apos;t kept here. Open them in the mailbox copy, only if you trust the sender.</li>
              </ul>
            )}
            {email?.truncated && <p className="mt-2 text-[13px] text-ink-3">This email was too long to keep in full.</p>}
            {email && <p className="mt-2 text-[13px] text-ink-3">{email.noReplyReason ? `${NO_REPLY_REASON[email.noReplyReason as NoReplyReason]}: no automatic answer` : email.status === "NEW" ? "The AI reads this within a few minutes" : email.outcome}.</p>}
          </div>
        </li>
      ))}
    </ol>
  );
}

import type { Metadata } from "next";
import { redirect } from "next/navigation";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { getStaffTicket, supportAgents } from "@/server/services/support";
import { orNotFound } from "@/server/page-helpers";
import { supportNoteAction, supportRecordAction, supportReplyAction, supportUpdateAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { ActionButton } from "@/components/ui/action-button";
import { Thread } from "@/components/support/thread";
import { Badge, buttonClass, Card, PageHeader } from "@/components/ui/primitives";
import { can } from "@/server/auth/actor";
import { CHAT_SOURCE, EMAIL_SOURCE, ENQUIRY_SOURCES, isEnquirySource, isOverdue, PRIORITY_LABEL, STAFF_STATUS_LABEL, STATUS_TONE, staffTicketPath, TICKET_PRIORITIES, TICKET_STATUSES, ticketCustomer } from "@/domain/support";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/domain/order-state";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Support ticket", robots: { index: false } };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Gate path="/admin/support" permission="support.handle">
      {async (actor) => {
        const { id } = await params;
        const [t, agents] = await Promise.all([orNotFound(getStaffTicket(actor, id)), supportAgents(actor)]);
        if (t.source === EMAIL_SOURCE || t.source === CHAT_SOURCE) redirect(staffTicketPath(t));
        const customer = ticketCustomer(t);
        const site = isEnquirySource(t.source) ? ENQUIRY_SOURCES[t.source] : null; // from one of our other websites
        const assignable = agents.filter((a) => a.id !== t.userId);
        return (
          <>
            <PageHeader
              eyebrow={<Link href="/admin/support" className="inline-flex min-h-11 items-center hover:underline">← Support desk</Link>}
              title={<span className="break-words">{t.subject}</span>}
              description={`${site ? `${site.label} enquiry ${t.externalRef}` : t.category} · opened ${formatDate(t.createdAt, true)}`}
              actions={<>{isOverdue(t) && <Badge tone="danger">Overdue</Badge>}<Badge tone={STATUS_TONE[t.status]}>{STAFF_STATUS_LABEL[t.status]}</Badge></>}
            />
            <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 space-y-6">
                <Thread viewer="staff" messages={t.messages.map((m) => ({ ...m, author: m.isAutomated ? "Vintology" : m.isStaff ? (m.author?.name ?? "Vintology") : customer }))} />
                {t.isOwn ? (
                  <Card className="p-5 text-[15px] text-ink-3">This is your own request, so another team member has to handle it.</Card>
                ) : t.status === "CLOSED" ? (
                  <Card className="flex flex-wrap items-center justify-between gap-3 p-5">
                    <p className="text-[15px] text-ink-3">This ticket is closed.</p>
                    <ActionButton action={supportUpdateAction} fields={{ ticketId: t.id, status: "OPEN" }} size="md">Reopen</ActionButton>
                  </Card>
                ) : (
                  <Card className="p-5">
                    {site && (
                      <div className="mb-5">
                        <h2 className="text-xl font-semibold">Answer {customer}</h2>
                        <p className="mb-3 mt-1 text-[15px] text-ink-3">They don&apos;t have a Vintology account, so reply by email or WhatsApp. Then record below what you sent.</p>
                        <div className="flex flex-wrap gap-3">
                          {t.contactEmail && <a className={buttonClass("primary", "md", "min-h-11")} href={`mailto:${encodeURIComponent(t.contactEmail)}?subject=${encodeURIComponent(`Re: ${t.subject} (${t.externalRef})`)}`}>Write an email</a>}
                          {t.contactPhone && <a className={buttonClass(t.contactEmail ? "outline" : "primary", "md", "min-h-11")} href={`https://wa.me/${t.contactPhone.replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer">Open WhatsApp</a>}
                        </div>
                      </div>
                    )}
                    <SimpleForm
                      action={site ? supportRecordAction : supportReplyAction}
                      hidden={{ ticketId: t.id }}
                      columns={1}
                      resetOnSuccess
                      submit={site ? "Record reply" : "Send reply"}
                      fields={[
                        { name: "body", label: site ? "What you sent" : `Reply to ${customer}`, type: "textarea", rows: 5, required: true, maxLength: 4000, hint: site ? "This only keeps a record. It is not sent to the customer." : "The customer gets this here and by email." },
                        { name: "resolve", label: "Mark as resolved", type: "checkbox" },
                      ]}
                    />
                  </Card>
                )}
              </div>

              <aside className="min-w-0 space-y-6">
                {!t.isOwn && (
                  <Card className="p-5">
                    <h2 className="mb-3 text-xl font-semibold">Manage</h2>
                    {t.assigneeId !== actor.userId && (
                      <div className="mb-4"><ActionButton action={supportUpdateAction} fields={{ ticketId: t.id, assigneeId: actor.userId }} size="md">Assign to me</ActionButton></div>
                    )}
                    <SimpleForm
                      key={`${t.status}-${t.priority}-${t.assigneeId}`}
                      action={supportUpdateAction}
                      hidden={{ ticketId: t.id }}
                      columns={1}
                      submit="Save changes"
                      fields={[
                        { name: "status", label: "Status", type: "select", required: true, defaultValue: t.status, options: TICKET_STATUSES.map((s) => ({ value: s, label: STAFF_STATUS_LABEL[s] })) },
                        { name: "priority", label: "Priority", type: "select", required: true, defaultValue: t.priority, options: TICKET_PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL[p] })) },
                        { name: "assigneeId", label: "Assigned to", type: "select", defaultValue: t.assigneeId ?? "", options: [{ value: "", label: "Unassigned" }, ...assignable.map((a) => ({ value: a.id, label: a.name }))] },
                      ]}
                    />
                  </Card>
                )}

                <Card className="p-5">
                  <h2 className="mb-3 text-xl font-semibold">Customer</h2>
                  <dl className="space-y-3 text-sm">
                    <div><dt className="text-ink-4">Name</dt><dd className="break-words font-medium">{customer}</dd></div>
                    {(t.user?.email ?? t.contactEmail) && <div><dt className="text-ink-4">Email</dt><dd className="break-all">{t.user?.email ?? t.contactEmail}</dd></div>}
                    {t.contactPhone && <div><dt className="text-ink-4">WhatsApp or phone</dt><dd className="break-words">{t.contactPhone}</dd></div>}
                    {t.user && <div><dt className="text-ink-4">Member since</dt><dd>{formatDate(t.user.createdAt)}{t.user.status !== "ACTIVE" && ` · ${t.user.status.toLowerCase()}`}</dd></div>}
                    {t.user && <div><dt className="text-ink-4">History</dt><dd>{t.user._count.orders} orders · {t.user._count.tickets} tickets</dd></div>}
                    {site && (
                      <div>
                        <dt className="text-ink-4">Website</dt>
                        <dd>{site.label}</dd>
                        {site.adminUrl && t.externalRef && <dd><a href={site.adminUrl(t.externalRef)} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-11 items-center underline underline-offset-4">Open in its admin, with any design file</a></dd>}
                      </div>
                    )}
                    {t.order && (
                      <div>
                        <dt className="text-ink-4">About order</dt>
                        <dd>{t.order.number} · {ORDER_STATUS_LABEL[t.order.status as OrderStatus]}{can(actor, "order.manage_all") && <> · <Link href="/admin/orders" className="underline underline-offset-4">Orders</Link></>}</dd>
                      </div>
                    )}
                  </dl>
                </Card>

                <Card className="p-5">
                  <h2 className="text-xl font-semibold">Staff notes</h2>
                  <p className="mb-3 text-[13px] text-ink-3">Only staff can see these.</p>
                  {t.notes.length > 0 && (
                    <ul className="mb-4 space-y-3">
                      {t.notes.map((n) => (
                        <li key={n.id} className="rounded-xl bg-paper-2 p-3 text-sm">
                          <p className="mb-1 text-[12px] text-ink-3">{n.author.name} · {formatDate(n.createdAt, true)}</p>
                          <p className="whitespace-pre-line break-words">{n.body}</p>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!t.isOwn && <SimpleForm action={supportNoteAction} hidden={{ ticketId: t.id }} columns={1} resetOnSuccess submit="Add note" fields={[{ name: "body", label: "New note", type: "textarea", rows: 3, required: true, maxLength: 4000 }]} />}
                </Card>
              </aside>
            </div>
          </>
        );
      }}
    </Gate>
  );
}

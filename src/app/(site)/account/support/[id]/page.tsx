import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { getMyTicket } from "@/server/services/support";
import { orNotFound } from "@/server/page-helpers";
import { ticketReplyAction, ticketResolveAction } from "@/app/actions/shop";
import { SimpleForm } from "@/components/ui/simple-form";
import { ActionButton } from "@/components/ui/action-button";
import { Thread } from "@/components/support/thread";
import { Badge, ButtonLink, Card, PageHeader } from "@/components/ui/primitives";
import { CUSTOMER_STATUS_LABEL, STATUS_TONE } from "@/domain/support";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Support request", robots: { index: false } };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Gate path="/account/support">
      {async (actor) => {
        const t = await orNotFound(getMyTicket(actor, (await params).id));
        const active = t.status === "OPEN" || t.status === "PENDING";
        return (
          <>
            <PageHeader
              eyebrow={<Link href="/account/support" className="inline-flex min-h-11 items-center hover:underline">← Support</Link>}
              title={<span className="break-words">{t.subject}</span>}
              description={<>{t.category} · opened {formatDate(t.createdAt)}{t.order && <> · <Link href={`/account/orders/${t.order.id}`} className="underline underline-offset-4">Order {t.order.number}</Link></>}</>}
              actions={<Badge tone={STATUS_TONE[t.status]}>{CUSTOMER_STATUS_LABEL[t.status]}</Badge>}
            />
            <Thread viewer="customer" messages={t.messages.map((m) => ({ ...m, author: m.isStaff ? "Vintology support" : "You" }))} />
            <Card className="mt-6 p-5">
              {t.status === "CLOSED" ? (
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[15px] text-ink-3">This request is closed.</p>
                  <ButtonLink href="/account/support" variant="outline" size="md">Open a new request</ButtonLink>
                </div>
              ) : (
                <>
                  <SimpleForm
                    action={ticketReplyAction}
                    hidden={{ ticketId: t.id }}
                    resetOnSuccess
                    columns={1}
                    submit="Send reply"
                    fields={[{ name: "body", label: t.status === "RESOLVED" ? "Still need help? Reply to reopen this request" : "Reply", type: "textarea", rows: 4, required: true, maxLength: 4000, hint: "Never send passwords, one-time codes or card numbers." }]}
                  />
                  {active && (
                    <div className="mt-4 border-t border-line pt-4">
                      <ActionButton action={ticketResolveAction} fields={{ ticketId: t.id }} size="md">My issue is solved</ActionButton>
                    </div>
                  )}
                </>
              )}
            </Card>
          </>
        );
      }}
    </Gate>
  );
}

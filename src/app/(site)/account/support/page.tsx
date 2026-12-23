import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { listTickets } from "@/server/services/engagement";
import { ticketAction } from "@/app/actions/shop";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Support", robots: { index: false } };

export default function SupportPage() {
  return (
    <Gate path="/account/support">
      {async (actor) => {
        const tickets = await listTickets(actor);
        return (
          <div className="space-y-6">
            <PageHeader title="Support" description="We usually reply within one business day." />
            <Card className="p-6">
              <h2 className="mb-4 text-2xl font-semibold">New request</h2>
              <SimpleForm
                action={ticketAction}
                resetOnSuccess
                submit="Send"
                fields={[
                  { name: "subject", label: "Subject", required: true },
                  { name: "category", label: "Topic", type: "select", options: ["Order", "Payment", "Bargaining", "Account", "Selling", "Other"], required: true },
                  { name: "body", label: "How can we help?", type: "textarea", required: true, wide: true },
                ]}
              />
            </Card>
            {tickets.map((t) => (
              <Card key={t.id} className="p-5">
                <div className="mb-3 flex items-center justify-between">
                  <p className="font-semibold">{t.subject} <span className="font-normal text-ink-4">· {t.category}</span></p>
                  <Badge tone={t.status === "OPEN" ? "warning" : t.status === "RESOLVED" || t.status === "CLOSED" ? "success" : "info"}>{t.status.toLowerCase()}</Badge>
                </div>
                <ul className="space-y-2">
                  {t.messages.map((m) => (
                    <li key={m.id} className={m.isStaff ? "rounded-xl bg-gold-wash p-3 text-sm" : "rounded-xl bg-paper-2 p-3 text-sm"}>
                      <p className="mb-1 flex items-center gap-2 text-[12px] text-ink-4">
                        <span>{m.isStaff ? "Vintology support" : "You"} · {formatDate(m.createdAt, true)}</span>
                        {m.isAutomated && <Badge tone="info">Automated</Badge>}
                      </p>
                      <p className="whitespace-pre-line">{m.body}</p>
                    </li>
                  ))}
                </ul>
                {t.status !== "CLOSED" && (
                  <div className="mt-3">
                    <SimpleForm action={ticketAction} hidden={{ ticketId: t.id }} resetOnSuccess columns={1} submit="Reply" fields={[{ name: "body", label: "Reply", type: "textarea", rows: 2, required: true }]} />
                  </div>
                )}
              </Card>
            ))}
          </div>
        );
      }}
    </Gate>
  );
}

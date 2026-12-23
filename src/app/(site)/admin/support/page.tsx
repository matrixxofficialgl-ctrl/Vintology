import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { staffTickets } from "@/server/services/admin";
import { ticketReplyAction } from "@/app/actions/admin";
import { SimpleForm } from "@/components/ui/simple-form";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Support", robots: { index: false } };

export default function Page() {
  return (
    <Gate path="/admin/support" permission="support.handle">
      {async (actor) => {
        const rows = await staffTickets(actor);
        return (
          <>
            <PageHeader title="Support tickets" />
            <div className="space-y-4">
              {rows.length === 0 && <p className="text-sm text-ink-4">No tickets.</p>}
              {rows.map((t) => (
                <Card key={t.id} className="p-5">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <p className="font-semibold">{t.subject} <span className="font-normal text-ink-4">· {t.category} · {t.user.name}</span></p>
                    <Badge tone={t.status === "OPEN" ? "warning" : "neutral"}>{t.status.toLowerCase()}</Badge>
                  </div>
                  <ul className="space-y-2">{t.messages.map((m) => <li key={m.id} className={m.isStaff ? "rounded-xl bg-gold-wash p-3 text-sm" : "rounded-xl bg-paper-2 p-3 text-sm"}><p className="flex items-center gap-2 text-[12px] text-ink-4"><span>{m.isStaff ? "Staff" : t.user.name} · {formatDate(m.createdAt, true)}</span>{m.isAutomated && <Badge tone="info">Automated</Badge>}</p><p className="whitespace-pre-line">{m.body}</p></li>)}</ul>
                  {t.status !== "CLOSED" && <div className="mt-3"><SimpleForm action={ticketReplyAction} hidden={{ ticketId: t.id }} columns={1} resetOnSuccess submit="Reply" fields={[{ name: "body", label: "Reply", type: "textarea", rows: 2, required: true }]} /></div>}
                </Card>
              ))}
            </div>
          </>
        );
      }}
    </Gate>
  );
}

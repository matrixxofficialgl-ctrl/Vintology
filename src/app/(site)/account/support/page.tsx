import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { listMyTickets, recentOrdersForTicket } from "@/server/services/support";
import { ticketAction } from "@/app/actions/shop";
import { SimpleForm } from "@/components/ui/simple-form";
import { Pager } from "@/components/ui/pager";
import { Badge, Card, PageHeader } from "@/components/ui/primitives";
import { CUSTOMER_STATUS_LABEL, STATUS_TONE, TICKET_TOPICS } from "@/domain/support";
import { formatDate, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Support", robots: { index: false } };

export default function SupportPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  return (
    <Gate path="/account/support">
      {async (actor) => {
        const [{ rows, page, pages }, orders] = await Promise.all([listMyTickets(actor, Number((await searchParams).page)), recentOrdersForTicket(actor)]);
        return (
          <div className="space-y-8">
            <PageHeader title="Support" description="We usually reply within one business day." />
            {rows.length > 0 && (
              <section aria-labelledby="requests">
                <h2 id="requests" className="mb-3 text-2xl font-semibold">Your requests</h2>
                <ul className="card divide-y divide-line overflow-hidden">
                  {rows.map((t) => (
                    <li key={t.id}>
                      <Link href={`/account/support/${t.id}`} className="flex flex-col gap-2 px-4 py-4 transition hover:bg-paper-2 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                        <span className="min-w-0">
                          <span className="block break-words font-medium">{t.subject}</span>
                          <span className="block text-[13px] text-ink-3">{t.category} · updated {timeAgo(t.updatedAt)}</span>
                        </span>
                        <Badge tone={STATUS_TONE[t.status]} className="shrink-0 self-start sm:self-center">{CUSTOMER_STATUS_LABEL[t.status]}</Badge>
                      </Link>
                    </li>
                  ))}
                </ul>
                <Pager path="/account/support" page={page} pages={pages} />
              </section>
            )}
            <Card className="p-5 sm:p-6">
              <h2 className="mb-4 text-2xl font-semibold">New request</h2>
              <SimpleForm
                action={ticketAction}
                resetOnSuccess
                submit="Send request"
                fields={[
                  { name: "category", label: "Topic", type: "select", options: [...TICKET_TOPICS], required: true },
                  ...(orders.length ? [{ name: "orderId", label: "Order", type: "select" as const, options: [{ value: "", label: "Not about an order" }, ...orders.map((o) => ({ value: o.id, label: `${o.number} · ${formatDate(o.placedAt)}` }))] }] : []),
                  { name: "subject", label: "Subject", required: true, maxLength: 120, wide: true },
                  { name: "body", label: "How can we help?", type: "textarea", required: true, wide: true, maxLength: 4000, hint: "Never send passwords, one-time codes or card numbers." },
                ]}
              />
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}

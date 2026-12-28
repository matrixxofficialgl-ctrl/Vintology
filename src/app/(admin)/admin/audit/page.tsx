import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { auditLogs } from "@/server/services/admin";
import { buttonClass, EmptyState, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Audit log", robots: { index: false } };

export default function Page({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  return (
    <Gate path="/admin/audit" permission="audit.view">
      {async (actor) => {
        const q = (await searchParams).q?.slice(0, 80);
        const rows = await auditLogs(actor, q);
        return (
          <>
            <PageHeader title="Audit log" description="Append-only record of sensitive actions." />
            <form role="search" className="mb-4 flex max-w-md gap-2">
              <input name="q" type="search" aria-label="Search the audit log" defaultValue={q} placeholder="Action, entity type or id" className="h-11 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-sm" />
              <button className={buttonClass("outline", "md")}>Search</button>
            </form>
            {rows.length === 0 ? <EmptyState title={q ? `Nothing matches “${q}”` : "No activity yet"} description="Try an action such as payout.paid, or paste an id." /> : <Table>
              <thead><tr><Th>When</Th><Th>Actor</Th><Th>Action</Th><Th>Entity</Th><Th>Change</Th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <Td className="whitespace-nowrap text-[12px]">{formatDate(r.createdAt, true)}</Td>
                    <Td className="text-[13px]">{r.actor?.name ?? "system"}</Td>
                    <Td className="font-mono text-[12px]">{r.action}</Td>
                    <Td className="text-[12px]">{r.entityType} <code className="text-ink-4">{r.entityId}</code></Td>
                    <Td className="max-w-xs truncate font-mono text-[11px] text-ink-3">{r.after ? JSON.stringify(r.after) : ""}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>}
          </>
        );
      }}
    </Gate>
  );
}

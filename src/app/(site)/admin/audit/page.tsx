import type { Metadata } from "next";
import { Gate } from "@/components/layout/gate";
import { auditLogs } from "@/server/services/admin";
import { PageHeader, Table, Td, Th } from "@/components/ui/primitives";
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
            <form className="mb-4"><input name="q" defaultValue={q} placeholder="Action, entity type or id" className="h-10 w-80 rounded-full border border-line bg-white px-4 text-sm" /></form>
            <Table>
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
            </Table>
          </>
        );
      }}
    </Gate>
  );
}

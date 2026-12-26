import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { listReports } from "@/server/services/admin";
import { reportHandleAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, Card, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Reports", robots: { index: false } };

export default function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return (
    <Gate path="/admin/reports" permission="report.handle">
      {async (actor) => {
        const s = (await searchParams).status;
        const status = s === "RESOLVED" || s === "DISMISSED" ? s : "OPEN";
        const { reports, flags } = await listReports(actor, status);
        return (
          <div className="space-y-6">
            <PageHeader title="Reports & fraud" />
            {flags.length > 0 && (
              <Card className="border-danger/30 p-5">
                <h2 className="mb-2 text-lg font-semibold text-danger">Open fraud flags</h2>
                <ul className="space-y-1 text-sm">{flags.map((f) => <li key={f.id}><Badge tone="danger">{f.severity.toLowerCase()}</Badge> {f.targetType} <code className="text-[12px]">{f.targetId}</code> — {f.reason} <span className="text-ink-4">· {timeAgo(f.createdAt)}</span></li>)}</ul>
              </Card>
            )}
            <div className="flex gap-1.5">{(["OPEN", "RESOLVED", "DISMISSED"] as const).map((t) => <Link key={t} href={`/admin/reports?status=${t}`} className={cn("tap inline-flex items-center justify-center rounded-full px-3 py-1 text-[13px]", status === t ? "bg-ink text-paper" : "border border-line bg-white")}>{t.toLowerCase()}</Link>)}</div>
            <Table>
              <thead><tr><Th>Target</Th><Th>Reason</Th><Th>Reporter</Th><Th>When</Th><Th /></tr></thead>
              <tbody>
                {reports.map((r) => (
                  <tr key={r.id}>
                    <Td className="text-[13px]">{r.targetType.toLowerCase()} <code className="text-[11px] text-ink-4">{r.targetId}</code></Td>
                    <Td>{r.reason}{r.details && <p className="text-[12px] text-ink-3">{r.details}</p>}</Td>
                    <Td className="text-[13px]">{r.reporter.name}</Td>
                    <Td className="text-[13px]">{timeAgo(r.createdAt)}</Td>
                    <Td>{status === "OPEN" && <div className="flex justify-end gap-1.5"><ActionButton action={reportHandleAction} fields={{ reportId: r.id, status: "RESOLVED" }} variant="primary">Resolve</ActionButton><ActionButton action={reportHandleAction} fields={{ reportId: r.id, status: "DISMISSED" }}>Dismiss</ActionButton></div>}</Td>
                  </tr>
                ))}
              </tbody>
            </Table>
          </div>
        );
      }}
    </Gate>
  );
}

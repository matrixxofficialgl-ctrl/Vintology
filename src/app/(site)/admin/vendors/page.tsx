import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { listVendors } from "@/server/services/admin";
import { vendorStatusAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { Badge, PageHeader, Table, Td, Th } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";
import { cn, formatDate } from "@/lib/utils";
import type { VendorStatus } from "@/generated/prisma/client";

export const metadata: Metadata = { title: "Vendors", robots: { index: false } };

const STATUSES: VendorStatus[] = ["PENDING", "APPROVED", "SUSPENDED", "REJECTED"];
const TONE = { PENDING: "warning", APPROVED: "success", SUSPENDED: "danger", REJECTED: "neutral" } as const;

export default function Page({ searchParams }: { searchParams: Promise<{ status?: string }> }) {
  return (
    <Gate path="/admin/vendors" permission="vendor.approve">
      {async (actor) => {
        const s = (await searchParams).status as VendorStatus | undefined;
        const status = s && STATUSES.includes(s) ? s : undefined;
        const rows = await listVendors(actor, status);
        return (
          <>
            <PageHeader title="Vendors" />
            <div className="mb-4 flex flex-wrap gap-1.5">
              <Link href="/admin/vendors" className={cn("tap inline-flex items-center py-2 justify-center rounded-full px-3 text-[13px]", !status ? "bg-ink text-paper" : "border border-line bg-white")}>All</Link>
              {STATUSES.map((t) => <Link key={t} href={`/admin/vendors?status=${t}`} className={cn("tap inline-flex items-center py-2 justify-center rounded-full px-3 text-[13px]", status === t ? "bg-ink text-paper" : "border border-line bg-white")}>{t.toLowerCase()}</Link>)}
            </div>
            <Table>
              <thead><tr><Th>Store</Th><Th>Owner</Th><Th>Type</Th><Th>Status</Th><Th>Verification</Th><Th className="text-right">Listings / orders</Th><Th /></tr></thead>
              <tbody>
                {rows.map((v) => (
                  <tr key={v.id}>
                    <Td><Link href={`/admin/vendors/${v.id}`} className="font-semibold hover:text-gold-ink">{v.store?.name ?? "—"}</Link><p className="text-[12px] text-ink-4">joined {formatDate(v.createdAt)}{v.isDemo ? " · demo" : ""}</p></Td>
                    <Td>{v.owner.name}<p className="text-[12px] text-ink-4">{v.owner.email}</p></Td>
                    <Td className="text-[13px]">{v.type.toLowerCase()}</Td>
                    <Td><Badge tone={TONE[v.status]}>{v.status.toLowerCase()}</Badge></Td>
                    <Td><VerifiedBadge status={v.verificationStatus} /></Td>
                    <Td className="text-right tabular-nums">{v._count.listings} / {v._count.vendorOrders}</Td>
                    <Td>
                      <div className="flex justify-end gap-1.5">
                        {v.status !== "APPROVED" && <ActionButton action={vendorStatusAction} fields={{ vendorId: v.id, status: "APPROVED" }} variant="primary">Approve</ActionButton>}
                        {v.status === "PENDING" && <ActionButton action={vendorStatusAction} fields={{ vendorId: v.id, status: "REJECTED", reason: "Application not approved" }} confirm="Reject this vendor application?">Reject</ActionButton>}
                        {v.status === "APPROVED" && <ActionButton action={vendorStatusAction} fields={{ vendorId: v.id, status: "SUSPENDED", reason: "Suspended by admin" }} confirm="Suspend this vendor? Their live listings will be paused.">Suspend</ActionButton>}
                      </div>
                    </Td>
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

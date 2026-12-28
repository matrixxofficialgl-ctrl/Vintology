import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Gate } from "@/components/layout/gate";
import { vendorVerificationDetail } from "@/server/services/admin";
import { orNotFound } from "@/server/page-helpers";
import { verificationStatusAction } from "@/app/actions/admin";
import { ActionButton } from "@/components/ui/action-button";
import { SimpleForm } from "@/components/ui/simple-form";
import { Card, PageHeader } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "Vendor verification", robots: { index: false } };

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  return (
    <Gate path="/admin/vendors" permission="vendor.verify">
      {async (actor) => {
        const { id } = await params;
        const v = await orNotFound(vendorVerificationDetail(actor, id));
        return (
          <div className="space-y-6">
            <PageHeader eyebrow={<Link href="/admin/vendors" className="hover:underline">← Vendors</Link>} title={v.store?.name ?? "Vendor"} actions={<VerifiedBadge status={v.verificationStatus} />} description="Viewing this page is recorded in the audit log." />
            <Card className="grid grid-cols-1 gap-4 p-6 text-sm sm:grid-cols-2">
              <p><span className="text-ink-4">Owner</span><br />{v.owner.name} · {v.owner.email}{v.owner.phone ? ` · ${v.owner.phone}` : ""}</p>
              <p><span className="text-ink-4">Type / status</span><br />{v.type.toLowerCase()} · {v.status.toLowerCase()}</p>
              <p><span className="text-ink-4">Legal name</span><br />{v.legalName ?? "—"}</p>
              <p><span className="text-ink-4">Registration no.</span><br />{v.businessRegNo ?? "—"}</p>
            </Card>
            <Card className="p-6">
              <h2 className="mb-3 text-xl font-semibold">Documents</h2>
              {v.documents.length === 0 ? <p className="text-sm text-ink-4">No documents submitted.</p> : (
                <ul className="space-y-2 text-sm">
                  {v.documents.map((d) => (
                    <li key={d.id} className="flex justify-between gap-3 rounded-xl bg-paper-2 p-3">
                      <span>{d.type.replace(/_/g, " ").toLowerCase()} <span className="text-ink-4">· {formatDate(d.createdAt)}</span></span>
                      {d.viewUrl ? (
                        <a href={d.viewUrl} target="_blank" rel="noreferrer" className="text-[13px] font-medium text-gold-ink underline">View document</a>
                      ) : (
                        <code className="break-all text-[12px] text-ink-3">{d.storageKey}</code>
                      )}
                    </li>
                  ))}
                </ul>
              )}
              <p className="mt-2 text-[12px] text-ink-4">Private files are kept outside the public web root. View links are signed and expire after 15 minutes; where signed viewing is unavailable the storage key is shown instead.</p>
            </Card>
            <Card className="flex flex-wrap items-end gap-3 p-6">
              <ActionButton action={verificationStatusAction} fields={{ vendorId: v.id, status: "VERIFIED" }} variant="primary" size="md">Mark verified</ActionButton>
              <ActionButton action={verificationStatusAction} fields={{ vendorId: v.id, status: "UNDER_REVIEW" }} size="md">Under review</ActionButton>
              <SimpleForm action={verificationStatusAction} hidden={{ vendorId: v.id, status: "REJECTED" }} columns={1} submit="Reject verification" fields={[{ name: "note", label: "Reason shown to seller", required: true }]} />
            </Card>
          </div>
        );
      }}
    </Gate>
  );
}

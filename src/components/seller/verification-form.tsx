"use client";

import { useState } from "react";
import { FileCheck2, Loader2, Upload } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { verificationAction } from "@/app/actions/seller";

const field = "h-11 w-full rounded-xl border border-line bg-white px-3 text-sm";

export function VerificationForm({ business }: { business: boolean }) {
  const [docs, setDocs] = useState<{ key: string; name: string }[]>([]);
  const [busy, setBusy] = useState(false);
  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      for (const f of Array.from(files).slice(0, 5)) {
        const fd = new FormData();
        fd.append("file", f);
        fd.append("purpose", "verification");
        const res = await fetch("/api/uploads", { method: "POST", body: fd });
        const json = await res.json();
        if (!res.ok) toast.error(json.error ?? "Upload failed.");
        else setDocs((d) => [...d, { key: json.key, name: f.name }]);
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <ActionForm action={verificationAction} className="grid max-w-xl gap-4">
      <div>
        <label className="mb-1 block text-[13px] font-medium" htmlFor="legalName">{business ? "Registered business name" : "Full legal name (as on CNIC)"}</label>
        <input id="legalName" name="legalName" required className={field} />
      </div>
      {business && (
        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="businessRegNo">Registration / NTN number <span className="font-normal text-ink-4">(optional)</span></label>
          <input id="businessRegNo" name="businessRegNo" className={field} />
        </div>
      )}
      <div>
        <label className="mb-1 block text-[13px] font-medium" htmlFor="documentType">Document type</label>
        <select id="documentType" name="documentType" className={field}>
          {business && <option value="BUSINESS_REGISTRATION">Business registration certificate</option>}
          {business && <option value="TAX_CERTIFICATE">Tax certificate (NTN)</option>}
          <option value="NATIONAL_ID">National ID (CNIC)</option>
          <option value="PROOF_OF_ADDRESS">Proof of address</option>
        </select>
      </div>
      <div>
        <label className="flex cursor-pointer items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-2 p-6 text-sm text-ink-3 hover:border-gold">
          {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Upload className="h-5 w-5" />}
          {busy ? "Uploading…" : "Upload documents (image or PDF, max 8 MB)"}
          <input type="file" accept="image/*,application/pdf" multiple className="sr-only" disabled={busy} onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
        </label>
        <ul className="mt-2 space-y-1 text-[13px]">
          {docs.map((d) => (
            <li key={d.key} className="flex items-center gap-2 text-success"><FileCheck2 className="h-4 w-4" />{d.name}<input type="hidden" name="documentKey" value={d.key} /></li>
          ))}
        </ul>
      </div>
      <p className="text-[12px] text-ink-4">Documents are stored privately and only visible to Vintology&apos;s verification team. Every view is logged.</p>
      <SubmitButton disabled={busy || docs.length === 0}>Submit for verification</SubmitButton>
    </ActionForm>
  );
}

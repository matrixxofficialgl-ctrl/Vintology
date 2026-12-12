import type { Metadata } from "next";
import { BadgeCheck } from "lucide-react";
import { SellerGate } from "@/components/seller/seller-gate";
import { VerificationForm } from "@/components/seller/verification-form";
import { Card, PageHeader } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";

export const metadata: Metadata = { title: "Verification", robots: { index: false } };

export default function Page() {
  return (
    <SellerGate path="/seller/verification">
      {async (_actor, vendor) => (
        <>
          <PageHeader title="Verification" description="Verified sellers get a badge, rank higher in search and skip manual listing review." actions={<VerifiedBadge status={vendor.verificationStatus} />} />
          <Card className="p-6">
            {vendor.verificationStatus === "VERIFIED" ? (
              <p className="flex items-center gap-2 text-success"><BadgeCheck className="h-5 w-5" /> Your store is verified.</p>
            ) : vendor.verificationStatus === "SUBMITTED" || vendor.verificationStatus === "UNDER_REVIEW" ? (
              <p className="text-sm text-ink-3">Your documents are with our team. We&apos;ll notify you within 2 business days.</p>
            ) : (
              <>
                {vendor.verificationStatus === "REJECTED" && <p className="mb-4 rounded-xl bg-danger-wash p-3 text-sm text-danger">Your last submission wasn&apos;t approved. Please upload clearer or updated documents.</p>}
                <VerificationForm business={vendor.type !== "INDIVIDUAL"} />
              </>
            )}
          </Card>
        </>
      )}
    </SellerGate>
  );
}

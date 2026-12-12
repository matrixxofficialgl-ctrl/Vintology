import type { ReactNode } from "react";
import { Store } from "lucide-react";
import type { Actor } from "@/server/auth/actor";
import { primaryVendorFor } from "@/server/services/listings";
import { Gate } from "@/components/layout/gate";
import { ButtonLink, EmptyState } from "@/components/ui/primitives";

type Vendor = NonNullable<Awaited<ReturnType<typeof primaryVendorFor>>>;

/** Seller pages: signed-in user who is a member of a vendor (isolation is re-checked in every service). */
export function SellerGate({ path, children }: { path: string; children: (actor: Actor, vendor: Vendor) => Promise<ReactNode> | ReactNode }) {
  return (
    <Gate path={path}>
      {async (actor) => {
        const vendor = await primaryVendorFor(actor);
        if (!vendor)
          return (
            <EmptyState
              icon={<Store className="h-8 w-8" />}
              title="You haven't set up selling yet"
              description="Enable selling on your account to list items, accept offers and get paid."
              action={<ButtonLink href="/account/profile">Start selling</ButtonLink>}
            />
          );
        return <>{await children(actor, vendor)}</>;
      }}
    </Gate>
  );
}

export function VendorStatusBanner({ vendor }: { vendor: Vendor }) {
  if (vendor.status === "APPROVED" && vendor.verificationStatus === "VERIFIED") return null;
  const msg =
    vendor.status === "PENDING"
      ? "Your seller account is under review. You can prepare listings as drafts; they go live once approved."
      : vendor.status === "SUSPENDED" || vendor.status === "REJECTED"
        ? "Your seller account is suspended. Listings are hidden and you can't make changes. Contact support for help."
        : vendor.verificationStatus !== "VERIFIED"
          ? "Get verified to earn the Verified badge and skip manual listing review."
          : null;
  if (!msg) return null;
  const danger = vendor.status === "SUSPENDED" || vendor.status === "REJECTED";
  return (
    <div className={danger ? "mb-6 rounded-2xl bg-danger-wash p-4 text-sm text-danger" : "mb-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-gold/30 bg-gold-wash p-4 text-sm text-gold-ink"}>
      <span>{msg}</span>
      {!danger && vendor.verificationStatus !== "VERIFIED" && !["SUBMITTED", "UNDER_REVIEW"].includes(vendor.verificationStatus) && <ButtonLink href="/seller/verification" size="sm" variant="outline">Get verified</ButtonLink>}
    </div>
  );
}

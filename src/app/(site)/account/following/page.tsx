import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Store } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { listFollowing } from "@/server/services/engagement";
import { ActionButton } from "@/components/ui/action-button";
import { toggleFollowAction } from "@/app/actions/shop";
import { ButtonLink, EmptyState, PageHeader } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";

export const metadata: Metadata = { title: "Following", robots: { index: false } };

export default function FollowingPage() {
  return (
    <Gate path="/account/following">
      {async (actor) => {
        const rows = await listFollowing(actor);
        return (
          <>
            <PageHeader title="Stores you follow" />
            {rows.length === 0 ? (
              <EmptyState icon={<Store className="h-8 w-8" />} title="You're not following any stores" action={<ButtonLink href="/stores" size="sm">Browse stores</ButtonLink>} />
            ) : (
              <ul className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {rows.map((f) => (
                  <li key={f.vendorId} className="card flex items-center justify-between gap-3 p-4">
                    <Link href={f.vendor.store ? `/store/${f.vendor.store.slug}` : "/stores"} className="flex min-w-0 items-center gap-3">
                      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-ink font-display text-lg text-gold-2">{f.vendor.store?.name[0]}</span>
                      <span className="min-w-0">
                        <span className="block truncate font-semibold">{f.vendor.store?.name}</span>
                        <VerifiedBadge status={f.vendor.verificationStatus} />
                      </span>
                    </Link>
                    <ActionButton action={toggleFollowAction} fields={{ vendorId: f.vendorId }} variant="ghost">Unfollow</ActionButton>
                  </li>
                ))}
              </ul>
            )}
          </>
        );
      }}
    </Gate>
  );
}

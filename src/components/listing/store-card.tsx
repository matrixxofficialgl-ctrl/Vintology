import Link from "@/components/ui/link";
import { FeaturedMark } from "@/components/listing/listing-card";
import { TrustBadge } from "@/components/brand/trust-badge";
import { Stars } from "@/components/ui/primitives";
import { VerifiedBadge } from "@/components/ui/status";

type Store = {
  id: string; slug: string; name: string; tagline: string | null; description: string | null; followersCount: number;
  vendor: { verificationStatus: string; trustLevel: Parameters<typeof TrustBadge>[0]["level"]; trustBadges: Parameters<typeof TrustBadge>[0]["badges"]; ratingAvg: number; ratingCount: number };
};

export function StoreGrid({ stores, featured }: { stores: Store[]; featured?: boolean }) {
  return (
    <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
      {stores.map((s) => (
        <Link key={s.id} href={`/store/${s.slug}`} className="card group p-4 transition hover:shadow-[var(--shadow-lift)] sm:p-5">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-ink font-display text-xl font-semibold text-gold-2">{s.name[0]}</span>
            <div className="min-w-0">
              <p className="truncate font-semibold group-hover:text-gold-ink">{s.name}</p>
              <span className="flex flex-wrap items-center gap-1.5">
                {featured && <FeaturedMark />}
                <VerifiedBadge status={s.vendor.verificationStatus} />
                <TrustBadge level={s.vendor.trustLevel} badges={s.vendor.trustBadges} size="xs" omit={["VERIFIED"]} />
              </span>
            </div>
          </div>
          <p className="mt-3 line-clamp-2 text-[13px] text-ink-3">{s.tagline ?? s.description}</p>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 text-[12px] text-ink-4">
            {s.vendor.ratingCount > 0 ? <Stars value={s.vendor.ratingAvg} count={s.vendor.ratingCount} size={12} /> : <span>New store</span>}
            <span>{s.followersCount} {s.followersCount === 1 ? "follower" : "followers"}</span>
          </div>
        </Link>
      ))}
    </div>
  );
}

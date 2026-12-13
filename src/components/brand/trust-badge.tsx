import Link from "@/components/ui/link";
import { BadgeCheck, Handshake, ShieldCheck, Sparkles, Star, Zap, type LucideIcon } from "lucide-react";
import { BADGE_INFO, LEVELS, LEVEL_INFO, type BadgeKey, type TrustLevelKey } from "@/domain/reputation";
import { cn } from "@/lib/utils";

const ICON: Record<BadgeKey, LucideIcon> = {
  VERIFIED: ShieldCheck,
  TOP_RATED: Star,
  FAST_RESPONDER: Zap,
  POWER_BARGAINER: Handshake,
  TRUSTED_SELLER: BadgeCheck,
  EARLY_ADOPTER: Sparkles,
};

// Display order: strongest signals first.
const ORDER: BadgeKey[] = ["VERIFIED", "TRUSTED_SELLER", "TOP_RATED", "FAST_RESPONDER", "POWER_BARGAINER", "EARLY_ADOPTER"];

type Size = "xs" | "sm" | "md";

/**
 * VINTOLOGY TRUST level + reputation badges.
 *
 * - xs: icon-only chips (cards); level shown from Standard upwards
 * - sm: level + labelled badges (product detail, offers, messages)
 * - md: level + labelled badges + link to the criteria (storefronts, dashboards)
 *
 * Every chip has an accessible name and a tooltip explaining what it means.
 * Data comes from the server-computed cache (vendors/users.trustLevel,
 * trustBadges); nothing here is client-editable.
 */
export function TrustBadge({
  level,
  badges,
  size = "sm",
  max,
  omit = [],
  className,
}: {
  level: TrustLevelKey | string;
  badges: (BadgeKey | string)[];
  size?: Size;
  max?: number;
  omit?: BadgeKey[];
  className?: string;
}) {
  const lvl = LEVELS.find((l) => l.key === level) ?? LEVELS[0];
  const shown = ORDER.filter((b) => badges.includes(b) && !omit.includes(b)).slice(0, max ?? (size === "xs" ? 2 : 6));
  const showLevel = size !== "xs" || lvl.key !== "NEW";
  if (!showLevel && shown.length === 0) return null;
  return (
    <span className={cn("inline-flex flex-wrap items-center", size === "xs" ? "gap-1" : "gap-1.5", className)}>
      {showLevel && (
        <Chip size={size} tip={`Trust level: ${lvl.label}. ${LEVEL_INFO[lvl.key]}`} className={lvl.key === "PRO" || lvl.key === "EXPERT" ? "border-ink bg-ink text-gold-2" : "border-line bg-white text-ink-2"}>
          <span className={cn("font-mono uppercase", size === "xs" ? "text-[9px] tracking-[0.14em]" : "text-[10px] tracking-[0.18em]")}>{lvl.label}</span>
        </Chip>
      )}
      {shown.map((b) => {
        const Icon = ICON[b];
        const info = BADGE_INFO[b];
        return (
          <Chip key={b} size={size} tip={`${info.label}: ${info.description}`} className="border-gold/40 bg-gold-wash text-gold-ink">
            <Icon aria-hidden className={size === "xs" ? "h-3 w-3" : "h-3.5 w-3.5"} />
            {size === "xs" ? <span className="sr-only">{info.label}</span> : <span className="text-[12px] font-medium">{info.label}</span>}
          </Chip>
        );
      })}
      {size === "md" && (
        <Link href="/trust" className="text-[12px] text-ink-4 underline-offset-2 hover:text-ink hover:underline">
          How trust works
        </Link>
      )}
    </span>
  );
}

function Chip({ size, tip, className, children }: { size: Size; tip: string; className: string; children: React.ReactNode }) {
  return (
    <span
      tabIndex={0}
      title={tip}
      aria-label={tip}
      className={cn(
        "group relative inline-flex items-center gap-1 rounded-full border leading-none outline-none focus-visible:ring-2 focus-visible:ring-gold",
        size === "xs" ? "px-1.5 py-[3px]" : "px-2 py-1",
        className,
      )}
    >
      {children}
      <span role="tooltip" className="pointer-events-none absolute bottom-full left-1/2 z-30 mb-1.5 hidden w-60 -translate-x-1/2 rounded-lg bg-ink px-3 py-2 text-left font-sans text-[12px] font-normal normal-case leading-snug tracking-normal text-paper shadow-lg group-hover:block group-focus-visible:block">
        {tip}
      </span>
    </span>
  );
}

import { Badge } from "./primitives";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/domain/order-state";
import { titleCase } from "@/lib/utils";

type Tone = "neutral" | "gold" | "success" | "warning" | "danger" | "info" | "ink";

const ORDER_TONE: Partial<Record<OrderStatus, Tone>> = {
  PENDING_PAYMENT: "warning",
  PAID: "info",
  CONFIRMED: "info",
  PROCESSING: "info",
  READY_TO_SHIP: "info",
  SHIPPED: "gold",
  DELIVERED: "success",
  COMPLETED: "success",
  CANCELLED: "neutral",
  CANCELLATION_REQUESTED: "warning",
  RETURN_REQUESTED: "warning",
  RETURNED: "warning",
  REFUND_REQUESTED: "warning",
  REFUNDED: "neutral",
  DISPUTED: "danger",
};

export function OrderStatusBadge({ status }: { status: string }) {
  return <Badge tone={ORDER_TONE[status as OrderStatus] ?? "neutral"}>{ORDER_STATUS_LABEL[status as OrderStatus] ?? titleCase(status)}</Badge>;
}

const OFFER: Record<string, { tone: Tone; label: string }> = {
  PENDING: { tone: "warning", label: "Awaiting seller" },
  COUNTERED: { tone: "gold", label: "Countered" },
  ACCEPTED: { tone: "success", label: "Accepted" },
  REJECTED: { tone: "danger", label: "Declined" },
  EXPIRED: { tone: "neutral", label: "Expired" },
  CANCELLED: { tone: "neutral", label: "Withdrawn" },
  CONVERTED: { tone: "ink", label: "Purchased" },
};
export function OfferStatusBadge({ status }: { status: string }) {
  const s = OFFER[status] ?? { tone: "neutral" as Tone, label: titleCase(status) };
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

const LISTING: Record<string, Tone> = {
  DRAFT: "neutral",
  PENDING_REVIEW: "warning",
  APPROVED: "info",
  REJECTED: "danger",
  ACTIVE: "success",
  PAUSED: "neutral",
  SOLD: "ink",
  OUT_OF_STOCK: "warning",
  SUSPENDED: "danger",
};
export function ListingStatusBadge({ status }: { status: string }) {
  return <Badge tone={LISTING[status] ?? "neutral"}>{titleCase(status)}</Badge>;
}

const GENERIC: Record<string, Tone> = {
  PENDING: "warning",
  UNDER_REVIEW: "warning",
  APPROVED: "success",
  PROCESSING: "info",
  PAID: "success",
  REJECTED: "danger",
  SUSPENDED: "danger",
  VERIFIED: "success",
  UNVERIFIED: "neutral",
  SUBMITTED: "info",
  ACTIVE: "success",
  OPEN: "warning",
  OPENED: "warning",
  RESOLVED: "success",
  DISMISSED: "neutral",
  CLOSED: "neutral",
  REQUESTED: "warning",
  PROCESSED: "success",
  QUOTED: "gold",
  ACCEPTED: "success",
  IN_PROGRESS: "info",
  DELIVERED: "success",
  COMPLETED: "success",
  DECLINED: "danger",
  CANCELLED: "neutral",
  PUBLISHED: "success",
  HIDDEN: "neutral",
};
export function StatusBadge({ status }: { status: string }) {
  return <Badge tone={GENERIC[status] ?? "neutral"}>{titleCase(status)}</Badge>;
}

export function VerifiedBadge({ status, compact }: { status: string; compact?: boolean }) {
  if (status !== "VERIFIED") return null;
  return (
    <span className="inline-flex items-center gap-1 text-[12px] font-medium text-gold-ink" title="Verified seller">
      <svg width="14" height="14" viewBox="0 0 20 20" aria-hidden>
        <path d="M10 1l2.4 1.7 2.9-.2.9 2.8 2.4 1.7-.9 2.8.9 2.8-2.4 1.7-.9 2.8-2.9-.2L10 19l-2.4-1.7-2.9.2-.9-2.8L1.4 13l.9-2.8-.9-2.8 2.4-1.7.9-2.8 2.9.2z" fill="var(--color-gold)" />
        <path d="M6.5 10.2l2.3 2.3 4.7-4.8" stroke="#fff" strokeWidth="1.8" fill="none" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      {!compact && "Verified"}
    </span>
  );
}

import type { Metadata } from "next";
import { TrustBadge } from "@/components/brand/trust-badge";
import Image from "next/image";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { ArrowLeft, Handshake, Package, ShieldAlert } from "lucide-react";
import { requirePageActor } from "@/server/auth/session";
import { getConversation } from "@/server/services/messaging";
import { orNotFound } from "@/server/page-helpers";
import { Inbox } from "@/components/messaging/inbox";
import { BlockToggle, Composer, LiveRefresh, ScrollToBottom } from "@/components/messaging/live";
import { ReportButton } from "@/components/listing/product-client";
import { PageSkeleton } from "@/components/ui/primitives";
import { formatMoney } from "@/lib/money";
import { cn, timeAgo } from "@/lib/utils";

export const metadata: Metadata = { title: "Conversation", robots: { index: false } };

type Props = { params: Promise<{ id: string }> };

export default function ConversationPage(props: Props) {
  return (
    <div className="container-vt py-6">
      <Suspense fallback={<PageSkeleton />}>
        <Content {...props} />
      </Suspense>
    </div>
  );
}

async function Content({ params }: Props) {
  const { id } = await params;
  const actor = await requirePageActor(`/messages/${id}`);
  const c = await orNotFound(getConversation(actor, id));
  const others = c.participants.filter((p) => p.userId !== actor.userId);
  const other = others[0]?.user;
  const iBlocked = other ? c.blockedIds.includes(other.id) : false;
  return (
    <div className="card grid grid-cols-1 h-[78vh] overflow-hidden md:grid-cols-[340px_minmax(0,1fr)]">
      <LiveRefresh conversationId={c.id} />
      <div className="hidden border-r border-line md:block">
        <Inbox actor={actor} activeId={c.id} />
      </div>
      <div className="flex min-h-0 flex-col">
        <header className="flex items-center gap-3 border-b border-line p-3">
          <Link href="/messages" className="rounded-full p-1.5 hover:bg-paper-2 md:hidden" aria-label="Back to inbox">
            <ArrowLeft className="h-5 w-5" />
          </Link>
          {c.listing && (
            <Link href={`/product/${c.listing.slug}`} aria-label={c.listing.title} className="relative h-10 w-10 shrink-0 overflow-hidden rounded-lg bg-paper-2">
              {c.listing.images[0] && <Image src={c.listing.images[0].url} alt="" fill sizes="40px" className="object-cover" />}
            </Link>
          )}
          <div className="min-w-0 flex-1">
            <h1 className="flex min-w-0 items-center gap-2 text-base"><span className="truncate font-semibold">{other?.name ?? "Conversation"}</span>{other && c.trust[other.id] && <TrustBadge level={c.trust[other.id].level} badges={c.trust[other.id].badges} size="xs" max={2} />}</h1>
            {c.listing && (
              <Link href={`/product/${c.listing.slug}`} className="block truncate text-[12px] text-ink-3 hover:underline">
                {c.listing.title} · {formatMoney(c.listing.salePrice ?? c.listing.price, c.listing.currency)}
              </Link>
            )}
          </div>
          {other && (
            <div className="flex items-center gap-3">
              <BlockToggle userId={other.id} blocked={iBlocked} />
              <ReportButton targetType="CONVERSATION" targetId={c.id} label="Report" />
            </div>
          )}
        </header>
        <div className="flex-1 space-y-3 overflow-y-auto bg-paper-2/40 p-4" aria-live="polite">
          <p className="mx-auto flex max-w-md items-center gap-2 rounded-xl bg-white p-3 text-[12px] text-ink-3">
            <ShieldAlert className="h-4 w-4 shrink-0 text-gold" /> Keep payments on Vintology for buyer protection. Never share passwords or OTP codes.
          </p>
          {c.messages.map((m) => {
            const mine = m.senderId === actor.userId;
            if (m.type === "SYSTEM" || m.type === "OFFER" || m.type === "ORDER") {
              const meta = (m.metadata ?? {}) as { offerId?: string; orderId?: string };
              return (
                <div key={m.id} className="mx-auto flex max-w-md items-center gap-2 rounded-xl border border-gold/30 bg-gold-wash px-3 py-2 text-[13px] text-gold-ink">
                  {m.type === "ORDER" ? <Package className="h-4 w-4 shrink-0" /> : <Handshake className="h-4 w-4 shrink-0" />}
                  <span className="flex-1">{m.body}</span>
                  {meta.offerId && <Link className="font-semibold underline" href={`/account/offers/${meta.offerId}`}>View</Link>}
                </div>
              );
            }
            return (
              <div key={m.id} className={cn("flex", mine ? "justify-end" : "justify-start")}>
                <div className={cn("max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-sm", mine ? "rounded-br-md bg-ink text-paper" : "rounded-bl-md bg-white")}>
                  <p className="whitespace-pre-wrap break-words">{m.body}</p>
                  <p className={cn("mt-1 text-[10px]", mine ? "text-paper/50" : "text-ink-4")}>{timeAgo(m.createdAt)}</p>
                </div>
              </div>
            );
          })}
          <ScrollToBottom dep={c.messages.at(-1)?.id} />
        </div>
        <Composer conversationId={c.id} disabled={iBlocked} />
      </div>
    </div>
  );
}

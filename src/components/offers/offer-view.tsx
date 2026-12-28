import Image from "next/image";
import { TrustBadge } from "@/components/brand/trust-badge";
import Link from "@/components/ui/link";
import { Clock, Handshake, Lock } from "lucide-react";
import type { Actor } from "@/server/auth/actor";
import { getOfferForParty } from "@/server/services/offers";
import { orNotFound } from "@/server/page-helpers";
import { OfferStatusBadge } from "@/components/ui/status";
import { RespondButtons, CheckoutOfferButton } from "./offer-actions";
import { formatMoney } from "@/lib/money";
import { formatDate, timeLeft } from "@/lib/utils";

const ACTION_LABEL: Record<string, string> = {
  OFFER: "made an offer",
  COUNTER: "countered",
  ACCEPT: "accepted",
  REJECT: "declined",
  AUTO_ACCEPT: "Offer accepted automatically",
  AUTO_REJECT: "Offer declined automatically",
  EXPIRE: "Offer expired",
  CANCEL: "withdrew the offer",
  CONVERT: "Order placed at the agreed price",
};

export async function OfferView({ actor, offerId }: { actor: Actor; offerId: string }) {
  const o = await orNotFound(getOfferForParty(actor, offerId));
  const now = new Date();
  const isBuyer = o.role === "BUYER";
  const live = o.status === "PENDING" || o.status === "COUNTERED";
  const myTurn = live && o.awaiting === o.role;
  const checkoutOpen = o.status === "ACCEPTED" && isBuyer && o.checkoutExpiresAt && o.checkoutExpiresAt > now;
  const cur = formatMoney(o.currentAmount, o.currency);
  const productHref = `/product/${o.listing.slug}`;
  const orderId = o.orderItem?.vendorOrder.orderId;

  return (
    <div className="space-y-6">
      <div className="card flex flex-col gap-5 p-5 sm:flex-row sm:items-center">
        <Link href={productHref} className="relative h-24 w-24 shrink-0 overflow-hidden rounded-2xl bg-paper-2">
          {o.listing.images[0] && <Image src={o.listing.images[0].url} alt="" fill sizes="96px" className="object-cover" />}
        </Link>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <OfferStatusBadge status={o.status} />
            <span className="text-[13px] text-ink-4">Round {o.round}{o.maxRounds ? ` of ${o.maxRounds}` : ""}</span>
          </div>
          <Link href={productHref} className="mt-1 block text-xl font-semibold hover:text-gold-ink">{o.listing.title}</Link>
          <p className="text-[13px] text-ink-3">
            {o.variant.name} · Qty {o.quantity} · {isBuyer ? <>Seller: {o.vendor.store?.name}</> : <>Buyer: {o.buyer.name}</>}{" "}
            {isBuyer ? <TrustBadge level={o.vendor.trustLevel} badges={o.vendor.trustBadges} size="xs" max={3} /> : <TrustBadge level={o.buyer.trustLevel} badges={o.buyer.trustBadges} size="xs" max={3} />}
          </p>
        </div>
        <div className="text-right">
          <p className="text-[12px] uppercase tracking-wider text-ink-4">{o.status === "ACCEPTED" || o.status === "CONVERTED" ? "Agreed price" : "On the table"}</p>
          <p className="font-display text-4xl font-semibold tabular-nums">{cur}</p>
          <p className="text-[13px] text-ink-4 line-through">{formatMoney(o.originalPrice, o.currency)}</p>
        </div>
      </div>

      {checkoutOpen && (
        <div className="flex flex-col gap-3 rounded-3xl border border-gold/40 bg-gold-wash p-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <Lock className="mt-0.5 h-5 w-5 text-gold-ink" />
            <div>
              <p className="font-semibold">Your price is locked: {cur} each</p>
              <p className="text-[13px] text-ink-3">Reserved for you only. Checkout closes in {timeLeft(o.checkoutExpiresAt!)} ({formatDate(o.checkoutExpiresAt!, true)}).</p>
            </div>
          </div>
          <CheckoutOfferButton offerId={o.id} label={`Checkout at ${cur}`} />
        </div>
      )}
      {o.status === "ACCEPTED" && !isBuyer && (
        <p className="rounded-2xl bg-success-wash p-4 text-sm text-success">Accepted. The buyer has until {formatDate(o.checkoutExpiresAt!, true)} to complete checkout at {cur}.</p>
      )}
      {o.status === "CONVERTED" && orderId && (
        <p className="rounded-2xl bg-success-wash p-4 text-sm text-success">
          This offer became an order. <Link href={isBuyer ? `/account/orders/${orderId}` : "/seller/orders"} className="font-semibold underline">View order</Link>
        </p>
      )}

      {live && (
        <div className="card space-y-4 p-5">
          <p className="flex items-center gap-2 text-sm">
            <Clock className="h-4 w-4 text-gold" />
            {myTurn ? <b>Your move.</b> : <span>Waiting for the {o.awaiting === "SELLER" ? "seller" : "buyer"}.</span>}
            <span className="text-ink-3">Expires in {timeLeft(o.expiresAt)}.</span>
          </p>
          {!isBuyer && o.belowMinimum && <p className="rounded-xl bg-warning-wash p-3 text-[13px] text-warning">This amount is below the minimum you set. Only you can see this.</p>}
          <RespondButtons offerId={o.id} canRespond={myTurn} canCounter={myTurn && o.allowCounter} canCancel={isBuyer} currentLabel={cur} currency={o.currency} />
        </div>
      )}

      <section className="card p-5">
        <h2 className="mb-4 text-2xl font-semibold">Negotiation history</h2>
        <ol className="relative space-y-5 border-l border-line pl-6">
          {o.events.map((e) => {
            const who = e.actorRole === "SYSTEM" ? null : e.actorRole === o.role ? "You" : e.actorRole === "BUYER" ? (o.buyer.name ?? "Buyer") : (o.vendor.store?.name ?? "Seller");
            return (
              <li key={e.id} className="relative">
                <span className="absolute -left-[31px] top-0.5 flex h-4 w-4 items-center justify-center rounded-full border-2 border-paper bg-gold" />
                <p className="text-sm">
                  {who && <b>{who} </b>}
                  {ACTION_LABEL[e.action] ?? e.action.toLowerCase()}
                  {e.newAmount && <> — <b className="tabular-nums">{formatMoney(e.newAmount, o.currency)}</b></>}
                </p>
                {e.note && <p className="mt-1 rounded-xl bg-paper-2 px-3 py-2 text-[13px] text-ink-3">“{e.note}”</p>}
                <p className="mt-0.5 text-[12px] text-ink-4">{formatDate(e.createdAt, true)}</p>
              </li>
            );
          })}
        </ol>
      </section>
      <p className="flex items-center gap-2 text-[12px] text-ink-4"><Handshake className="h-4 w-4" /> Negotiations are private between buyer and seller. History can’t be edited.</p>
    </div>
  );
}

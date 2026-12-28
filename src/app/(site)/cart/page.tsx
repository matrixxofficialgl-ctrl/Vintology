import type { Metadata } from "next";
import Image from "next/image";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { AlertTriangle, Handshake, ShoppingBag } from "lucide-react";
import { requirePageActor } from "@/server/auth/session";
import { priceCart } from "@/server/services/cart";
import { db } from "@/server/db";
import { freeShippingThresholdMinor } from "@/domain/pricing";
import { CouponForm, LineActions, QuantitySelect, VariantSelect } from "@/components/commerce/cart-controls";
import { SummaryRow } from "@/components/commerce/summary";
import { listingHref } from "@/components/listing/listing-card";
import { ButtonLink, EmptyState, PageHeader, PageSkeleton } from "@/components/ui/primitives";
import { formatMoney, fromMinor } from "@/lib/money";

export const metadata: Metadata = { title: "Your cart", robots: { index: false } };

export default function CartPage() {
  return (
    <div className="container-vt py-8">
      <PageHeader title="Your cart" />
      <Suspense fallback={<PageSkeleton />}>
        <Cart />
      </Suspense>
    </div>
  );
}

async function Cart() {
  const actor = await requirePageActor("/cart");
  const cart = await priceCart(db, actor.userId);
  if (cart.groups.length === 0 && cart.saved.length === 0)
    return (
      <EmptyState
        icon={<ShoppingBag className="h-8 w-8" />}
        title="Your cart is empty"
        description="Find something you love — and don't forget you can make offers on many items."
        action={<ButtonLink href="/">Start shopping</ButtonLink>}
      />
    );
  return (
    <div className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_360px]">
      <div className="space-y-6">
        {cart.groups.map((g) => (
          <section key={g.vendorId} className="card overflow-hidden">
            <header className="flex items-center justify-between border-b border-line bg-paper-2/60 px-5 py-3">
              {g.store ? <Link href={`/store/${g.store.slug}`} className="font-semibold hover:text-gold-ink">{g.store.name}</Link> : <span className="font-semibold">Seller</span>}
              {g.subtotalMinor > 0 && g.subtotalMinor < freeShippingThresholdMinor(cart.currency) && (
                <span className="text-[12px] text-ink-3">Add {formatMoney(fromMinor(freeShippingThresholdMinor(cart.currency) - g.subtotalMinor), cart.currency)} for free standard delivery</span>
              )}
            </header>
            <ul className="divide-y divide-line">
              {g.lines.map((l) => (
                <li key={l.itemId} className="flex gap-4 p-5">
                  <Link href={listingHref(l)} aria-label={l.title} className="relative h-24 w-24 shrink-0 overflow-hidden rounded-xl bg-paper-2">
                    {l.imageUrl && <Image src={l.imageUrl} alt="" fill sizes="96px" className="object-cover" />}
                  </Link>
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex justify-between gap-3">
                      <div className="min-w-0">
                        <Link href={listingHref(l)} className="line-clamp-2 font-medium hover:text-gold-ink">{l.title}</Link>
                        {l.siblings.length > 1 && !l.offerId ? null : <p className="text-[13px] text-ink-4">{l.variantName}</p>}
                        {l.offerId && !l.issue && (
                          <p className="mt-1 inline-flex items-center gap-1 rounded-full bg-gold-wash px-2 py-0.5 text-[12px] font-semibold text-gold-ink">
                            <Handshake className="h-3.5 w-3.5" /> Your agreed price
                          </p>
                        )}
                      </div>
                      <div className="text-right">
                        <p className="font-semibold tabular-nums">{formatMoney(fromMinor(l.lineMinor), l.currency)}</p>
                        {l.unitMinor < l.listUnitMinor && <p className="text-[12px] text-ink-4 line-through">{formatMoney(fromMinor(l.listUnitMinor * l.quantity), l.currency)}</p>}
                      </div>
                    </div>
                    {l.issue && (
                      <p className="flex items-center gap-1.5 text-[13px] text-danger"><AlertTriangle className="h-4 w-4" />{l.issue}</p>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="flex gap-2">
                        {!l.offerId && <VariantSelect itemId={l.itemId} current={l.variantId} options={l.siblings} />}
                        <QuantitySelect itemId={l.itemId} quantity={l.quantity} max={l.stock} disabled={!!l.offerId} />
                      </div>
                      <LineActions itemId={l.itemId} saved={false} />
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        ))}

        {cart.saved.length > 0 && (
          <section>
            <h2 className="mb-3 text-2xl font-semibold">Saved for later</h2>
            <ul className="card divide-y divide-line">
              {cart.saved.map((l) => (
                <li key={l.itemId} className="flex items-center gap-4 p-4">
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-lg bg-paper-2">
                    {l.imageUrl && <Image src={l.imageUrl} alt="" fill sizes="64px" className="object-cover" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <Link href={listingHref(l)} className="line-clamp-1 font-medium">{l.title}</Link>
                    <p className="text-sm tabular-nums text-ink-3">{formatMoney(fromMinor(l.unitMinor), l.currency)}</p>
                  </div>
                  <LineActions itemId={l.itemId} saved />
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>

      {cart.groups.length > 0 && (
        <aside className="card h-fit space-y-4 p-6 lg:sticky lg:top-36">
          <h2 className="text-2xl font-semibold">Order summary</h2>
          <div className="space-y-2">
            <SummaryRow label={`Subtotal (${cart.itemCount} items)`} minor={cart.subtotalMinor} currency={cart.currency} />
            <SummaryRow label="Estimated delivery" minor={cart.shippingMinor} currency={cart.currency} />
            {cart.discountMinor > 0 && <SummaryRow label="Discounts" minor={cart.discountMinor} currency={cart.currency} negative />}
            <SummaryRow label="Total" minor={cart.grandTotalMinor} currency={cart.currency} strong />
          </div>
          <CouponForm applied={cart.appliedCoupons} />
          {cart.hasIssues && <p className="rounded-xl bg-danger-wash p-3 text-[13px] text-danger">Some items need your attention before checkout.</p>}
          <ButtonLink href="/checkout" size="lg" className={cart.hasIssues ? "pointer-events-none w-full opacity-50" : "w-full"} aria-disabled={cart.hasIssues}>
            Proceed to checkout
          </ButtonLink>
          <p className="text-center text-[12px] text-ink-4">Delivery is calculated per seller. Final totals are confirmed at checkout.</p>
        </aside>
      )}
    </div>
  );
}

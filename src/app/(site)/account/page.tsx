import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Handshake, Heart, Package, Bell } from "lucide-react";
import { Gate } from "@/components/layout/gate";
import { db } from "@/server/db";
import { myTrust } from "@/server/services/reputation";
import { TrustPanel } from "@/components/brand/trust-panel";
import { listBuyerOrders } from "@/server/services/orders";
import { ActionButton } from "@/components/ui/action-button";
import { resendVerificationAction } from "@/app/actions/auth";
import { ButtonLink, Card, EmptyState, PageHeader, StatCard } from "@/components/ui/primitives";
import { OrderStatusBadge } from "@/components/ui/status";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

export const metadata: Metadata = { title: "My account", robots: { index: false } };

export default function AccountHome() {
  return (
    <Gate path="/account">
      {async (actor) => {
        const now = new Date();
        const [user, orders, liveOffers, wish, unread, trust] = await Promise.all([
          db.user.findUniqueOrThrow({ where: { id: actor.userId }, select: { emailVerifiedAt: true, name: true } }),
          listBuyerOrders(actor, "active"),
          db.offer.count({ where: { buyerId: actor.userId, OR: [{ status: { in: ["PENDING", "COUNTERED"] }, expiresAt: { gt: now } }, { status: "ACCEPTED", checkoutExpiresAt: { gt: now } }] } }),
          db.wishlistItem.count({ where: { userId: actor.userId } }),
          db.notification.count({ where: { userId: actor.userId, readAt: null } }),
          myTrust(actor),
        ]);
        const isSeller = actor.vendorIds.length > 0;
        return (
          <div className="space-y-8">
            <PageHeader eyebrow="My account" title={`Hello, ${user.name?.split(" ")[0] ?? "there"}`} />
            {!user.emailVerifiedAt && (
              <div className="flex flex-col gap-3 rounded-2xl border border-warning/30 bg-warning-wash p-4 text-sm text-warning sm:flex-row sm:items-center sm:justify-between">
                <span>Please verify your email to secure your account and receive order updates.</span>
                <ActionButton action={resendVerificationAction} fields={{}}>Resend email</ActionButton>
              </div>
            )}
            <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
              <Link href="/account/orders"><StatCard label="Active orders" value={orders.length} /></Link>
              <Link href="/account/offers"><StatCard label="Live offers" value={liveOffers} /></Link>
              <Link href="/account/wishlist"><StatCard label="Wishlist" value={wish} /></Link>
              <Link href="/account/notifications"><StatCard label="Unread notifications" value={unread} /></Link>
            </div>
            <TrustPanel title="Your buyer reputation" detail={trust} scopeNote="Earned from completed purchases. It is separate from any store you run." />
            <section>
              <div className="mb-3 flex items-end justify-between">
                <h2 className="text-2xl font-semibold">Active orders</h2>
                <Link href="/account/orders" className="tap inline-flex items-center text-sm text-gold-ink hover:underline">All orders</Link>
              </div>
              {orders.length === 0 ? (
                <EmptyState icon={<Package className="h-8 w-8" />} title="No active orders" action={<ButtonLink href="/" size="sm">Browse the marketplace</ButtonLink>} />
              ) : (
                <ul className="space-y-3">
                  {orders.slice(0, 5).map((o) => (
                    <li key={o.id}>
                      <Link href={`/account/orders/${o.id}`} className="card flex items-center justify-between gap-4 p-4 hover:shadow-[var(--shadow-soft)]">
                        <div className="min-w-0">
                          <p className="font-semibold">{o.number}</p>
                          <p className="truncate text-[13px] text-ink-3">{o.vendorOrders.flatMap((v) => v.items.map((i) => i.titleSnapshot)).join(", ")}</p>
                          <p className="text-[12px] text-ink-4">{formatDate(o.placedAt)}</p>
                        </div>
                        <div className="text-right">
                          <OrderStatusBadge status={o.status} />
                          <p className="mt-1 font-semibold tabular-nums">{formatMoney(o.grandTotal, o.currency)}</p>
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <Card className="p-5"><Handshake className="mb-2 h-6 w-6 text-gold" /><p className="font-semibold">Bargain Zone</p><p className="mb-3 text-[13px] text-ink-3">Items whose sellers accept offers.</p><ButtonLink href="/bargain" size="sm" variant="outline">Explore</ButtonLink></Card>
              <Card className="p-5"><Heart className="mb-2 h-6 w-6 text-gold" /><p className="font-semibold">Your wishlist</p><p className="mb-3 text-[13px] text-ink-3">Keep an eye on price drops.</p><ButtonLink href="/account/wishlist" size="sm" variant="outline">Open</ButtonLink></Card>
              <Card className="p-5"><Bell className="mb-2 h-6 w-6 text-gold" /><p className="font-semibold">{isSeller ? "Seller Centre" : "Start selling"}</p><p className="mb-3 text-[13px] text-ink-3">{isSeller ? "Manage listings, orders and payouts." : "Turn what you own into income."}</p><ButtonLink href={isSeller ? "/seller" : "/sell"} size="sm" variant="outline">{isSeller ? "Go" : "Learn more"}</ButtonLink></Card>
            </div>
          </div>
        );
      }}
    </Gate>
  );
}

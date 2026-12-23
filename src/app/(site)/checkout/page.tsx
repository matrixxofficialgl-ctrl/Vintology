import { trackView } from "@/server/services/analytics";
import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { requirePageActor } from "@/server/auth/session";
import { priceCart } from "@/server/services/cart";
import { availablePaymentMethods } from "@/server/payments";
import { db } from "@/server/db";
import { CheckoutForm } from "@/components/commerce/checkout-form";
import { CITIES } from "@/domain/cities";
import { PageHeader, PageSkeleton } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Checkout", robots: { index: false } };

export default function CheckoutPage() {
  return (
    <div className="container-vt py-8">
      <PageHeader title="Checkout" description="Secure checkout — your order is split by seller automatically." />
      <Suspense fallback={<PageSkeleton />}>
        <Content />
      </Suspense>
    </div>
  );
}

async function Content() {
  const actor = await requirePageActor("/checkout");
  await trackView("checkout_view", { actor });
  const [cart, addresses] = await Promise.all([priceCart(db, actor.userId), db.address.findMany({ where: { userId: actor.userId }, orderBy: [{ isDefault: "desc" }, { createdAt: "desc" }] })]);
  const groups = cart.groups.filter((g) => g.lines.length > 0);
  if (groups.length === 0 || cart.hasIssues) redirect("/cart");
  return (
    <CheckoutForm
      groups={groups.map((g) => ({
        vendorId: g.vendorId,
        storeName: g.store?.name ?? "Seller",
        subtotalMinor: g.subtotalMinor,
        lines: g.lines.map((l) => ({ itemId: l.itemId, title: l.title, variantName: l.variantName, quantity: l.quantity, lineMinor: l.lineMinor })),
      }))}
      addresses={addresses.map((a) => ({ id: a.id, label: a.label, fullName: a.fullName, phone: a.phone, line1: a.line1, city: a.city, isDefault: a.isDefault }))}
      methods={availablePaymentMethods(cart.currency)}
      subtotalMinor={cart.subtotalMinor}
      discountMinor={cart.discountMinor}
      cities={CITIES}
      currency={cart.currency}
    />
  );
}

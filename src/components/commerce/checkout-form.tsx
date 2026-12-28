"use client";

import { useMemo, useState } from "react";
import { Lock } from "lucide-react";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { checkoutAction } from "@/app/actions/shop";
import { DELIVERY_METHODS, deliveryFeeMinor, freeShippingThresholdMinor, type DeliveryMethod } from "@/domain/pricing";
import { formatMoney, fromMinor } from "@/lib/money";
import { cn } from "@/lib/utils";

type Group = { vendorId: string; storeName: string; subtotalMinor: number; lines: { itemId: string; title: string; variantName: string; quantity: number; lineMinor: number }[] };
type Address = { id: string; label: string; fullName: string; phone: string; line1: string; city: string; isDefault: boolean };
type Method = { key: string; label: string; description: string; hosted?: boolean };



export function CheckoutForm({ groups, addresses, methods, subtotalMinor, discountMinor, cities, currency = "PKR" }: { groups: Group[]; addresses: Address[]; methods: Method[]; subtotalMinor: number; discountMinor: number; cities: string[]; currency?: string }) {
  const money = (m: number) => formatMoney(fromMinor(m), currency);
  const [idem] = useState(() => crypto.randomUUID());
  const [addressId, setAddressId] = useState(addresses.find((a) => a.isDefault)?.id ?? addresses[0]?.id ?? "new");
  const [delivery, setDelivery] = useState<Record<string, DeliveryMethod>>(() => Object.fromEntries(groups.map((g) => [g.vendorId, "STANDARD"])));
  const [method, setMethod] = useState(methods[0]?.key ?? "cod");

  const shippingFor = (g: Group) => {
    const m = delivery[g.vendorId] ?? "STANDARD";
    return m === "STANDARD" && g.subtotalMinor >= freeShippingThresholdMinor(currency) ? 0 : deliveryFeeMinor(m, currency);
  };
  const shipping = useMemo(() => groups.reduce((s, g) => s + shippingFor(g), 0), [groups, delivery]); // eslint-disable-line react-hooks/exhaustive-deps
  const total = subtotalMinor + shipping - discountMinor;

  return (
    <ActionForm action={checkoutAction} successToast={false} className="grid grid-cols-1 gap-8 lg:grid-cols-[minmax(0,1fr)_380px]">
      <input type="hidden" name="idempotencyKey" value={idem} />
      <div className="space-y-6">
        <section className="card p-6">
          <h2 className="mb-4 text-2xl font-semibold">1. Delivery address</h2>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {addresses.map((a) => (
              <label key={a.id} className={cn("cursor-pointer rounded-2xl border p-4 text-sm transition focus-within:ring-2 focus-within:ring-gold-ink focus-within:ring-offset-2", addressId === a.id ? "border-ink bg-paper-2" : "border-line hover:border-ink-4")}>
                <input type="radio" name="addressId" value={a.id} checked={addressId === a.id} onChange={() => setAddressId(a.id)} className="sr-only" />
                <p className="font-semibold">{a.label} · {a.fullName}</p>
                <p className="text-ink-3">{a.line1}, {a.city}</p>
                <p className="text-ink-3">{a.phone}</p>
              </label>
            ))}
            <label className={cn("flex cursor-pointer items-center justify-center rounded-2xl border border-dashed p-4 text-sm font-medium focus-within:ring-2 focus-within:ring-gold-ink focus-within:ring-offset-2", addressId === "new" ? "border-ink bg-paper-2" : "border-line")}>
              <input type="radio" name="addressId" value="new" checked={addressId === "new"} onChange={() => setAddressId("new")} className="sr-only" />+ New address
            </label>
          </div>
          {addressId === "new" && (
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Text name="fullName" label="Full name" autoComplete="name" />
              <Text name="phone" label="Phone" autoComplete="tel" inputMode="tel" placeholder="03XX XXXXXXX" />
              <Text name="line1" label="Address" autoComplete="address-line1" className="sm:col-span-2" />
              <Text name="line2" label="Apartment, area (optional)" autoComplete="address-line2" required={false} className="sm:col-span-2" />
              <div>
                <label className="mb-1 block text-[13px] font-medium" htmlFor="city">City</label>
                <select id="city" name="city" required className="h-11 w-full rounded-xl border border-line bg-white px-3 text-sm">
                  {cities.map((c) => <option key={c}>{c}</option>)}
                </select>
              </div>
              <Text name="postalCode" label="Postal code (optional)" autoComplete="postal-code" required={false} />
              <label className="flex items-center gap-2 text-sm sm:col-span-2">
                <input type="checkbox" name="saveAddress" defaultChecked className="h-4 w-4 accent-[var(--color-gold)]" /> Save this address
              </label>
            </div>
          )}
        </section>

        <section className="card p-6">
          <h2 className="mb-4 text-2xl font-semibold">2. Delivery</h2>
          <div className="space-y-5">
            {groups.map((g) => (
              <div key={g.vendorId} className="rounded-2xl border border-line p-4">
                <p className="mb-2 font-semibold">{g.storeName}</p>
                <ul className="mb-3 space-y-1 text-[13px] text-ink-3">
                  {g.lines.map((l) => (
                    <li key={l.itemId} className="flex justify-between gap-3">
                      <span className="line-clamp-1">{l.quantity} × {l.title} <span className="text-ink-4">({l.variantName})</span></span>
                      <span className="tabular-nums">{money(l.lineMinor)}</span>
                    </li>
                  ))}
                </ul>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(Object.keys(DELIVERY_METHODS) as DeliveryMethod[]).map((m) => {
                    const fee = m === "STANDARD" && g.subtotalMinor >= freeShippingThresholdMinor(currency) ? 0 : deliveryFeeMinor(m, currency);
                    const on = delivery[g.vendorId] === m;
                    return (
                      <label key={m} className={cn("cursor-pointer rounded-xl border px-3 py-2 text-[13px] focus-within:ring-2 focus-within:ring-gold-ink focus-within:ring-offset-2", on ? "border-ink bg-paper-2" : "border-line")}>
                        <input type="radio" name={`delivery:${g.vendorId}`} value={m} checked={on} onChange={() => setDelivery((d) => ({ ...d, [g.vendorId]: m }))} className="sr-only" />
                        <span className="block font-medium">{DELIVERY_METHODS[m].label}</span>
                        <span className="text-ink-3">{fee === 0 ? "Free" : money(fee)}</span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </section>

        <section className="card p-6">
          <h2 className="mb-4 text-2xl font-semibold">3. Payment</h2>
          <div className="space-y-2">
            {methods.map((m) => (
              <label key={m.key} className={cn("flex cursor-pointer items-start gap-3 rounded-2xl border p-4", method === m.key ? "border-ink bg-paper-2" : "border-line")}>
                <input type="radio" name="paymentMethod" value={m.key} checked={method === m.key} onChange={() => setMethod(m.key)} className="mt-1 accent-[var(--color-ink)]" />
                <span>
                  <span className="block font-medium">{m.label}</span>
                  <span className="text-[13px] text-ink-3">{m.description}</span>
                </span>
              </label>
            ))}
          </div>
          {methods.find((m) => m.key === method)?.hosted && (
            <p className="mt-3 rounded-xl bg-paper-2 p-3 text-[13px] text-ink-2">
              After you place the order you&apos;ll be taken to the payment provider&apos;s secure page to pay. Your items are held for 60 minutes; the order is confirmed once the provider confirms the payment.
            </p>
          )}
          {method === "sandbox_card" && (
            <div className="mt-3 rounded-xl bg-info-wash p-3 text-[13px] text-info">
              Sandbox: card details are never collected here. A real gateway would tokenise them in its own hosted field.
              <input type="hidden" name="paymentToken" value="tok_sandbox_ok" />
            </div>
          )}
          <textarea name="notes" aria-label="Delivery notes (optional)" maxLength={500} rows={2} placeholder="Delivery notes (optional)" className="mt-4 w-full rounded-xl border border-line bg-white px-3 py-2 text-sm" />
        </section>
      </div>

      <aside className="card h-fit space-y-3 p-6 lg:sticky lg:top-36">
        <h2 className="text-2xl font-semibold">Summary</h2>
        <Row label="Subtotal" value={money(subtotalMinor)} />
        <Row label="Delivery" value={shipping === 0 ? "Free" : money(shipping)} />
        {discountMinor > 0 && <Row label="Discounts" value={`−${money(discountMinor)}`} className="text-success" />}
        <div className="flex justify-between border-t border-line pt-3 text-xl font-semibold">
          <span>Total</span>
          <span className="tabular-nums">{money(total)}</span>
        </div>
        <label className="flex items-start gap-2 text-[13px] text-ink-3">
          <input type="checkbox" name="acceptTerms" required className="mt-0.5 h-4 w-4 accent-[var(--color-gold)]" />
          <span>I agree to the <a href="/terms" className="underline">Terms</a>, <a href="/privacy" className="underline">Privacy Policy</a> and <a href="/returns-policy" className="underline">Returns Policy</a>.</span>
        </label>
        <FieldError name="acceptTerms" />
        <SubmitButton size="lg" className="w-full" pendingText="Placing order…">
          <Lock className="h-4 w-4" /> Place order
        </SubmitButton>
        <p className="text-center text-[12px] text-ink-4">Prices, stock and agreed bargains are re-verified when you place the order.</p>
      </aside>
    </ActionForm>
  );
}

function Row({ label, value, className }: { label: string; value: string; className?: string }) {
  return (
    <div className={cn("flex justify-between text-sm text-ink-2", className)}>
      <span>{label}</span>
      <span className="tabular-nums">{value}</span>
    </div>
  );
}

function Text({ name, label, className, required = true, ...rest }: { name: string; label: string; className?: string; required?: boolean } & React.ComponentProps<"input">) {
  return (
    <div className={className}>
      <label className="mb-1 block text-[13px] font-medium" htmlFor={name}>{label}</label>
      <input id={name} name={name} required={required} className="h-11 w-full rounded-xl border border-line bg-white px-3 text-sm" {...rest} />
      <FieldError name={name} />
    </div>
  );
}

"use client";

import { useState } from "react";
import { promotionRequestAction } from "@/app/actions/promotions";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { needsCategory, needsListing, PLACEMENTS, type PlacementKey } from "@/domain/promotions";
import { cn } from "@/lib/utils";

type Plan = { id: string; name: string; description: string | null; placements: PlacementKey[]; days: number; maxListings: number; price: string };
const field = "w-full rounded-xl border border-line bg-white px-3 text-sm focus:border-gold focus:outline-none";

export function PromotionForm({ plans, listings, categories, idempotencyKey }: { plans: Plan[]; listings: { id: string; title: string }[]; categories: { id: string; name: string }[]; idempotencyKey: string }) {
  const [planId, setPlanId] = useState("");
  const plan = plans.find((p) => p.id === planId);
  return (
    <ActionForm action={promotionRequestAction} onSuccess={() => setPlanId("")} className="space-y-6">
      <input type="hidden" name="idempotencyKey" value={idempotencyKey} />
      <fieldset>
        <legend className="mb-3 font-semibold">Choose a plan</legend>
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {plans.map((p) => (
            <label key={p.id} className={cn("flex cursor-pointer gap-3 rounded-2xl border bg-white p-4 focus-within:ring-4 focus-within:ring-gold/15", p.id === planId ? "border-gold" : "border-line hover:border-gold/50")}>
              <input type="radio" name="planId" value={p.id} checked={p.id === planId} onChange={() => setPlanId(p.id)} required className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-gold)]" />
              <span className="min-w-0 text-sm">
                <span className="block font-semibold">{p.name}</span>
                <span className="block text-ink-2">{p.price} for {p.days} days</span>
                {p.description && <span className="mt-1 block text-[13px] text-ink-3">{p.description}</span>}
                <span className="mt-1 block text-[13px] text-ink-3">{p.placements.map((t) => PLACEMENTS[t].where).join(". ")}.</span>
              </span>
            </label>
          ))}
        </div>
        <FieldError name="planId" />
      </fieldset>

      {plan && needsListing(plan.placements) && (
        <fieldset key={plan.id}>
          <legend className="mb-2 font-semibold">{plan.maxListings === 1 ? "Listing to promote" : `Listings to promote (up to ${plan.maxListings})`}</legend>
          {listings.length === 0 ? (
            <p className="text-sm text-ink-3">You need a live listing first. Listings can be promoted once they are approved.</p>
          ) : (
            <div className="max-h-72 divide-y divide-line overflow-y-auto rounded-xl border border-line bg-white">
              {listings.map((l) => (
                <label key={l.id} className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-paper">
                  <input type={plan.maxListings === 1 ? "radio" : "checkbox"} name="listingIds" value={l.id} className="h-5 w-5 shrink-0 accent-[var(--color-gold)]" /> {l.title}
                </label>
              ))}
            </div>
          )}
          <FieldError name="listingIds" />
        </fieldset>
      )}

      {plan && needsCategory(plan.placements) && (
        <div className="max-w-md">
          <label htmlFor="promo-category" className="mb-1 block text-[13px] font-medium">Category page</label>
          <select id="promo-category" name="categoryId" required defaultValue="" className={cn(field, "h-11")}>
            <option value="" disabled>Choose a category</option>
            {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
          <FieldError name="categoryId" />
        </div>
      )}

      {plan && (
        <>
          <div className="max-w-xl">
            <label htmlFor="promo-note" className="mb-1 block text-[13px] font-medium">Note for our team <span className="font-normal text-ink-4">(optional)</span></label>
            <textarea id="promo-note" name="note" rows={3} maxLength={500} className={cn(field, "py-2")} />
          </div>
          <p className="text-[13px] text-ink-3">Nothing is charged now. We check the request first, then tell you how to pay. The promotion starts only after your payment is verified and it is approved.</p>
          <SubmitButton variant="gold">Request promotion</SubmitButton>
        </>
      )}
    </ActionForm>
  );
}

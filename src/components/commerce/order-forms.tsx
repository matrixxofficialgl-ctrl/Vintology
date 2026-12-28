"use client";

import { useState } from "react";
import { Star } from "lucide-react";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { buyerOrderAction, reviewAction } from "@/app/actions/shop";
import { Dialog } from "@/components/listing/product-client";
import { buttonClass } from "@/components/ui/primitives";
import { cn } from "@/lib/utils";

const field = "w-full rounded-xl border border-line bg-white px-3 py-2 text-sm";

export function StarInput({ name = "rating" }: { name?: string }) {
  const [v, setV] = useState(0);
  const [hover, setHover] = useState(0);
  return (
    <div role="radiogroup" aria-label="Rating" className="flex gap-1" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <label key={n} className="cursor-pointer" onMouseEnter={() => setHover(n)}>
          <input type="radio" name={name} value={n} required className="sr-only" aria-label={`${n} star${n === 1 ? "" : "s"}`} onChange={() => setV(n)} />
          <Star className={cn("h-8 w-8 transition", (hover || v) >= n ? "fill-gold text-gold" : "text-line-2")} strokeWidth={1.25} />
          <span className="sr-only">{n} star{n > 1 ? "s" : ""}</span>
        </label>
      ))}
    </div>
  );
}

export function ReviewDialog({ orderItemId, target, label }: { orderItemId: string; target: "PRODUCT" | "SELLER" | "SERVICE"; label: string }) {
  return (
    <Dialog title={label} trigger={label} triggerClassName={buttonClass("outline", "sm")}>
      {(close) => (
        <ActionForm action={reviewAction} onSuccess={close} className="space-y-3">
          <input type="hidden" name="orderItemId" value={orderItemId} />
          <input type="hidden" name="target" value={target} />
          <StarInput />
          <FieldError name="rating" />
          <input name="title" maxLength={100} placeholder="Headline (optional)" className={field} />
          <textarea name="body" required minLength={10} maxLength={2000} rows={4} placeholder="What did you like or dislike?" className={field} />
          <FieldError name="body" />
          <SubmitButton className="w-full">Publish review</SubmitButton>
        </ActionForm>
      )}
    </Dialog>
  );
}

export function ReturnDialog({ orderItemId, vendorOrderId }: { orderItemId: string; vendorOrderId: string }) {
  return (
    <Dialog title="Request a return" trigger="Return item" triggerClassName={buttonClass("ghost", "sm")}>
      {(close) => (
        <ActionForm action={buyerOrderAction} resetOnSuccess onSuccess={close} className="space-y-3">
          <input type="hidden" name="op" value="return" />
          <input type="hidden" name="orderItemId" value={orderItemId} />
          <input type="hidden" name="vendorOrderId" value={vendorOrderId} />
          <select name="reason" required className={field}>
            <option value="">Choose a reason</option>
            {["Item not as described", "Damaged or defective", "Wrong item received", "Missing parts", "No longer needed"].map((r) => <option key={r}>{r}</option>)}
          </select>
          <textarea name="details" maxLength={2000} rows={3} placeholder="Details (optional)" className={field} />
          <SubmitButton className="w-full">Submit return request</SubmitButton>
        </ActionForm>
      )}
    </Dialog>
  );
}

export function DisputeDialog({ vendorOrderId }: { vendorOrderId: string }) {
  return (
    <Dialog title="Open a dispute" trigger="Open dispute" triggerClassName={buttonClass("ghost", "sm", "text-danger")}>
      {(close) => (
        <ActionForm action={buyerOrderAction} resetOnSuccess onSuccess={close} className="space-y-3">
          <input type="hidden" name="op" value="dispute" />
          <input type="hidden" name="vendorOrderId" value={vendorOrderId} />
          <p className="text-[13px] text-ink-3">Our team reviews disputes within 2 business days. Seller payouts for this order are held until it&apos;s resolved.</p>
          <select name="reason" required className={field}>
            <option value="">What went wrong?</option>
            {["Item not received", "Item significantly not as described", "Counterfeit item", "Seller unresponsive", "Return not honoured", "Other"].map((r) => <option key={r}>{r}</option>)}
          </select>
          <textarea name="description" required minLength={20} maxLength={4000} rows={4} placeholder="Describe what happened" className={field} />
          <SubmitButton variant="danger" className="w-full">Open dispute</SubmitButton>
        </ActionForm>
      )}
    </Dialog>
  );
}

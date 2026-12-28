"use client";

import { useRef, useState } from "react";
import { Bookmark, ShoppingBag, Trash2 } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { couponAction, updateCartAction } from "@/app/actions/shop";

/** The buyer's choice while it saves; follows the server's value, and goes back to it if the save fails. */
function useSavedChoice<T>(saved: T) {
  const [choice, setChoice] = useState(saved);
  const [seen, setSeen] = useState(saved);
  if (seen !== saved) {
    setSeen(saved);
    setChoice(saved);
  }
  return [choice, setChoice, () => setChoice(saved)] as const;
}

export function QuantitySelect({ itemId, quantity, max, disabled }: { itemId: string; quantity: number; max: number; disabled?: boolean }) {
  const ref = useRef<HTMLFormElement>(null);
  const [choice, setChoice, revert] = useSavedChoice(quantity);
  const opts = Array.from({ length: Math.max(quantity, Math.min(20, max)) }, (_, i) => i + 1);
  return (
    <ActionForm action={updateCartAction} successToast={false} onError={revert} ref={ref}>
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="op" value="qty" />
      <label className="sr-only" htmlFor={`q-${itemId}`}>Quantity</label>
      <select id={`q-${itemId}`} name="quantity" value={choice} disabled={disabled} onChange={(e) => { setChoice(Number(e.target.value)); ref.current?.requestSubmit(); }} className="h-9 rounded-full border border-line bg-white px-3 text-sm">
        {opts.map((n) => (
          <option key={n} value={n}>Qty {n}</option>
        ))}
      </select>
    </ActionForm>
  );
}

export function VariantSelect({ itemId, current, options }: { itemId: string; current: string; options: { id: string; name: string }[] }) {
  const ref = useRef<HTMLFormElement>(null);
  const [choice, setChoice, revert] = useSavedChoice(current);
  if (options.length < 2) return null;
  return (
    <ActionForm action={updateCartAction} successToast={false} onError={revert} ref={ref}>
      <input type="hidden" name="itemId" value={itemId} />
      <input type="hidden" name="op" value="variant" />
      <select name="variantId" aria-label="Option" value={choice} onChange={(e) => { setChoice(e.target.value); ref.current?.requestSubmit(); }} className="h-9 rounded-full border border-line bg-white px-3 text-sm">
        {options.map((o) => (
          <option key={o.id} value={o.id}>{o.name}</option>
        ))}
      </select>
    </ActionForm>
  );
}

export function LineActions({ itemId, saved }: { itemId: string; saved: boolean }) {
  return (
    <div className="flex items-center gap-3 text-[13px]">
      <ActionForm action={updateCartAction} successToast={false}>
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="op" value="save" />
        <button className="inline-flex items-center gap-1 text-ink-3 hover:text-ink">
          {saved ? <ShoppingBag className="h-3.5 w-3.5" /> : <Bookmark className="h-3.5 w-3.5" />}
          {saved ? "Move to cart" : "Save for later"}
        </button>
      </ActionForm>
      <ActionForm action={updateCartAction} successToast={false}>
        <input type="hidden" name="itemId" value={itemId} />
        <input type="hidden" name="op" value="remove" />
        <button className="inline-flex items-center gap-1 text-ink-3 hover:text-danger">
          <Trash2 className="h-3.5 w-3.5" /> Remove
        </button>
      </ActionForm>
    </div>
  );
}

export function CouponForm({ applied }: { applied: string[] }) {
  return (
    <div className="space-y-2">
      <ActionForm action={couponAction} resetOnSuccess className="flex gap-2">
        <input name="code" placeholder="Coupon code" aria-label="Coupon code" className="h-10 min-w-0 flex-1 rounded-full border border-line bg-white px-4 text-sm uppercase" />
        <SubmitButton variant="outline">Apply</SubmitButton>
      </ActionForm>
      {applied.map((c) => (
        <ActionForm key={c} action={couponAction} className="flex items-center justify-between rounded-full bg-success-wash px-4 py-1.5 text-[13px] text-success">
          <span className="font-semibold">{c}</span>
          <input type="hidden" name="remove" value={c} />
          <button className="hover:underline">Remove</button>
        </ActionForm>
      ))}
    </div>
  );
}

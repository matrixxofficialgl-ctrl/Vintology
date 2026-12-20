"use client";

import { useState } from "react";
import { ShoppingBag, Zap } from "lucide-react";
import { ActionForm, SubmitButton } from "@/components/ui/action-form";
import { addToCartAction } from "@/app/actions/shop";
import { formatMoney, fromMinor } from "@/lib/money";
import Link from "@/components/ui/link";
import { buttonClass } from "@/components/ui/primitives";
import type { VariantVM } from "./product-client";

/**
 * Sticky bottom bar shown on phones/small tablets (hidden lg:hidden).
 * Mirrors the primary CTA from PurchasePanel so the buyer never loses the
 * "Add to cart / Buy now" buttons when they scroll down through the description.
 *
 * Phase F (RESPONSIVE.md §2 — sticky Add to Cart / Buy Now on mobile).
 */
export function StickyBuyBar({
  variantId,
  unit,
  currency,
  outOfStock,
  signedIn,
}: {
  variantId: string;
  unit: number;
  currency: string;
  outOfStock: boolean;
  signedIn: boolean;
}) {
  const [qty] = useState(1);

  return (
    <div
      className="fixed inset-x-0 bottom-0 z-30 flex items-center gap-2 border-t border-line bg-paper/95 px-3 py-2 backdrop-blur-sm
                 safe-pb lg:hidden"
      style={{ paddingBottom: "calc(0.5rem + env(safe-area-inset-bottom))" }}
    >
      <span className="shrink-0 font-display text-lg font-semibold tabular-nums">
        {formatMoney(fromMinor(unit), currency)}
      </span>

      {outOfStock ? (
        <span className="ml-auto rounded-full bg-paper-2 px-4 py-2 text-sm text-ink-4">Out of stock</span>
      ) : signedIn ? (
        <div className="ml-auto flex gap-2">
          <ActionForm action={addToCartAction}>
            <input type="hidden" name="variantId" value={variantId} />
            <input type="hidden" name="quantity" value={qty} />
            <SubmitButton variant="outline" size="sm">
              <ShoppingBag className="h-4 w-4" /> Add
            </SubmitButton>
          </ActionForm>
          <ActionForm action={addToCartAction} successToast={false}>
            <input type="hidden" name="variantId" value={variantId} />
            <input type="hidden" name="quantity" value={qty} />
            <input type="hidden" name="buyNow" value="1" />
            <SubmitButton size="sm">
              <Zap className="h-4 w-4" /> Buy now
            </SubmitButton>
          </ActionForm>
        </div>
      ) : (
        <Link href="/login" className={`${buttonClass("primary", "sm")} ml-auto`}>
          Sign in to buy
        </Link>
      )}
    </div>
  );
}
"use client";

import Image from "next/image";
import Link from "@/components/ui/link";
import { useMemo, useState, type ReactNode } from "react";
import { Flag, Handshake, MessageCircle, Minus, Plus, Share2, ShoppingBag, X, Zap } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { addToCartAction, makeOfferAction, reportAction, requestServiceAction, startConversationAction } from "@/app/actions/shop";
import { buttonClass } from "@/components/ui/primitives";
import { suggestedOffers } from "@/domain/bargain";
import { currencySymbol, formatMoney, fromMinor } from "@/lib/money";
import { cn } from "@/lib/utils";

// ---------------------------------------------------------------- gallery

export function Gallery({ images, title }: { images: { id: string; url: string; alt: string | null }[]; title: string }) {
  const [active, setActive] = useState(0);
  const img = images[active];
  return (
    <div className="space-y-3">
      <div className="relative aspect-square overflow-hidden rounded-3xl border border-line bg-paper-2">
        {img ? (
          <Image src={img.url} alt={img.alt ?? title} fill priority sizes="(max-width: 1024px) 100vw, 50vw" className="object-cover" />
        ) : (
          <div className="flex h-full items-center justify-center font-display text-7xl text-ink-4">V</div>
        )}
      </div>
      {images.length > 1 && (
        <div className="no-scrollbar flex gap-2 overflow-x-auto" role="tablist" aria-label="Product images">
          {images.map((im, i) => (
            <button
              key={im.id}
              role="tab"
              aria-selected={i === active}
              aria-label={`Image ${i + 1}`}
              onClick={() => setActive(i)}
              className={cn("relative h-20 w-20 shrink-0 overflow-hidden rounded-xl border-2 transition", i === active ? "border-gold" : "border-transparent opacity-70 hover:opacity-100")}
            >
              <Image src={im.url} alt="" fill sizes="80px" className="object-cover" />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// ---------------------------------------------------------------- dialog

export function Dialog({ trigger, title, children, triggerClassName }: { trigger: ReactNode; title: string; children: (close: () => void) => ReactNode; triggerClassName?: string }) {
  // callback ref held in state so render never reads a ref
  const [dialog, setDialog] = useState<HTMLDialogElement | null>(null);
  const close = () => dialog?.close();
  return (
    <>
      <button type="button" className={triggerClassName} onClick={() => dialog?.showModal()}>
        {trigger}
      </button>
      <dialog
        ref={setDialog}
        className="m-auto w-[min(92vw,480px)] rounded-3xl border border-line bg-paper p-0 text-ink shadow-2xl backdrop:bg-ink/60 backdrop:backdrop-blur-sm"
        onClick={(e) => e.target === dialog && close()}
      >
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h2 className="text-2xl font-semibold">{title}</h2>
          <button type="button" onClick={close} aria-label="Close" className="rounded-full p-1.5 hover:bg-paper-2">
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="p-6">{children(close)}</div>
      </dialog>
    </>
  );
}

// ---------------------------------------------------------------- purchase

export type VariantVM = { id: string; name: string; priceMinor: number; stock: number; isDefault: boolean };

export function PurchasePanel({
  listingId,
  variants,
  listPriceMinor,
  compareAtMinor,
  currency,
  bargainEnabled,
  allowCounter,
  offerExpiryHours,
  signedIn,
  isOwner,
  sold,
  liveOfferId,
  wishlist,
}: {
  listingId: string;
  variants: VariantVM[];
  listPriceMinor: number;
  compareAtMinor: number | null;
  currency: string;
  bargainEnabled: boolean;
  allowCounter: boolean;
  offerExpiryHours: number;
  signedIn: boolean;
  isOwner: boolean;
  sold: boolean;
  liveOfferId: string | null;
  wishlist: ReactNode;
}) {
  const [variantId, setVariantId] = useState((variants.find((v) => v.isDefault) ?? variants[0])?.id ?? "");
  const [qty, setQty] = useState(1);
  const variant = variants.find((v) => v.id === variantId);
  const unit = variant?.priceMinor ?? listPriceMinor;
  const stock = variant?.stock ?? 0;
  const outOfStock = sold || stock < 1;
  const maxQty = Math.min(20, Math.max(1, stock));

  return (
    <div className="space-y-5">
      <div>
        <div className="flex items-baseline gap-3">
          <span className="font-display text-4xl font-semibold tabular-nums">{formatMoney(fromMinor(unit), currency)}</span>
          {compareAtMinor && compareAtMinor > unit && (
            <>
              <span className="text-lg text-ink-4 line-through">{formatMoney(fromMinor(compareAtMinor), currency)}</span>
              <span className="rounded-full bg-danger-wash px-2 py-0.5 text-[12px] font-semibold text-danger">−{Math.round((1 - unit / compareAtMinor) * 100)}%</span>
            </>
          )}
        </div>
        <p className={cn("mt-1 text-sm", outOfStock ? "text-danger" : stock <= 3 ? "text-warning" : "text-success")}>
          {sold ? "Sold" : outOfStock ? "Out of stock" : stock <= 3 ? `Only ${stock} left` : "In stock"}
        </p>
      </div>

      {variants.length > 1 && (
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">Option</legend>
          <div className="flex flex-wrap gap-2">
            {variants.map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setVariantId(v.id);
                  setQty(1);
                }}
                aria-pressed={v.id === variantId}
                disabled={v.stock < 1}
                className={cn(
                  "rounded-full border px-4 py-2 text-sm transition disabled:cursor-not-allowed disabled:line-through disabled:opacity-40",
                  v.id === variantId ? "border-ink bg-ink text-paper" : "border-line bg-white hover:border-ink",
                )}
              >
                {v.name}
              </button>
            ))}
          </div>
        </fieldset>
      )}

      {!outOfStock && !isOwner && (
        <div className="flex items-center gap-3">
          <span className="text-sm font-semibold">Quantity</span>
          <div className="inline-flex items-center rounded-full border border-line bg-white">
            <button type="button" aria-label="Decrease quantity" className="p-2.5 disabled:opacity-30" disabled={qty <= 1} onClick={() => setQty((q) => q - 1)}>
              <Minus className="h-4 w-4" />
            </button>
            <span className="w-8 text-center tabular-nums" aria-live="polite">{qty}</span>
            <button type="button" aria-label="Increase quantity" className="p-2.5 disabled:opacity-30" disabled={qty >= maxQty} onClick={() => setQty((q) => q + 1)}>
              <Plus className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {isOwner ? (
        <div className="rounded-2xl border border-gold/40 bg-gold-wash p-4 text-sm">
          This is your listing. <Link href="/seller/listings" className="font-semibold underline">Manage it in Seller Centre</Link>.
        </div>
      ) : (
        <div className="space-y-2.5">
          {!signedIn ? (
            <Link href="/login" className={buttonClass("primary", "lg", "w-full")}>
              Sign in to buy
            </Link>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <ActionForm action={addToCartAction}>
                <input type="hidden" name="variantId" value={variantId} />
                <input type="hidden" name="quantity" value={qty} />
                <SubmitButton variant="outline" size="lg" className="w-full" disabled={outOfStock}>
                  <ShoppingBag className="h-4 w-4" /> Add to cart
                </SubmitButton>
              </ActionForm>
              <ActionForm action={addToCartAction} successToast={false}>
                <input type="hidden" name="variantId" value={variantId} />
                <input type="hidden" name="quantity" value={qty} />
                <input type="hidden" name="buyNow" value="1" />
                <SubmitButton size="lg" className="w-full" disabled={outOfStock}>
                  <Zap className="h-4 w-4" /> Buy now
                </SubmitButton>
              </ActionForm>
            </div>
          )}

          {bargainEnabled && !outOfStock && (
            liveOfferId ? (
              <Link href={`/account/offers/${liveOfferId}`} className={buttonClass("gold", "lg", "w-full")}>
                <Handshake className="h-5 w-5" /> View your offer
              </Link>
            ) : signedIn ? (
              <OfferDialog
                listingId={listingId}
                variantId={variantId}
                quantity={qty}
                unitMinor={unit}
                currency={currency}
                allowCounter={allowCounter}
                offerExpiryHours={offerExpiryHours}
              />
            ) : (
              <Link href="/login" className={buttonClass("gold", "lg", "w-full")}>
                <Handshake className="h-5 w-5" /> Sign in to make an offer
              </Link>
            )
          )}
          <div className="grid grid-cols-2 gap-2.5">
            {wishlist}
            <ShareButton />
          </div>
        </div>
      )}
    </div>
  );
}

function OfferDialog({ listingId, variantId, quantity, unitMinor, currency, allowCounter, offerExpiryHours }: { listingId: string; variantId: string; quantity: number; unitMinor: number; currency: string; allowCounter: boolean; offerExpiryHours: number }) {
  const [amount, setAmount] = useState("");
  const [result, setResult] = useState<{ offerId: string; status: string } | null>(null);
  const suggestions = useMemo(() => suggestedOffers(unitMinor), [unitMinor]);
  const amountMinor = Math.round(Number(amount.replace(/[, ]/g, "")) * 100);
  const pct = amount && Number.isFinite(amountMinor) ? Math.round((1 - amountMinor / unitMinor) * 100) : null;

  return (
    <Dialog
      title="Make an offer"
      triggerClassName={buttonClass("gold", "lg", "w-full")}
      trigger={
        <>
          <Handshake className="h-5 w-5" /> Make an offer
        </>
      }
    >
      {() =>
        result ? (
          <div className="space-y-4 text-center">
            <p className="font-display text-3xl font-semibold">
              {result.status === "ACCEPTED" ? "Offer accepted!" : result.status === "REJECTED" ? "Offer declined" : "Offer sent"}
            </p>
            <p className="text-sm text-ink-3">
              {result.status === "ACCEPTED"
                ? "Your price is locked for you. Complete checkout before the deadline shown on your offer."
                : result.status === "REJECTED"
                  ? "The seller isn't able to accept that price. You can try a different amount later."
                  : `The seller has ${offerExpiryHours} hours to respond. We'll notify you the moment they do.`}
            </p>
            <Link href={`/account/offers/${result.offerId}`} className={buttonClass("primary", "md", "w-full")}>
              View offer
            </Link>
          </div>
        ) : (
          <ActionForm action={makeOfferAction} successToast={false} onSuccess={(d) => setResult(d as { offerId: string; status: string })} className="space-y-4">
            <input type="hidden" name="listingId" value={listingId} />
            <input type="hidden" name="variantId" value={variantId} />
            <input type="hidden" name="quantity" value={quantity} />
            <p className="text-sm text-ink-3">
              Listed at <b className="text-ink">{formatMoney(fromMinor(unitMinor), currency)}</b>
              {quantity > 1 && <> each × {quantity}</>}. Offers are private between you and the seller.
            </p>
            <div>
              <label htmlFor="offer-amount" className="mb-1.5 block text-sm font-semibold">
                Your offer per item ({currencySymbol(currency)})
              </label>
              <input
                id="offer-amount"
                name="amount"
                inputMode="decimal"
                autoFocus
                required
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="e.g. 9,500"
                className="h-14 w-full rounded-2xl border border-line bg-white px-4 font-display text-3xl tabular-nums focus:border-gold focus:outline-none"
              />
              <FieldError name="amount" />
              {pct !== null && pct > 0 && pct < 100 && <p className="mt-1 text-[13px] text-ink-3">{pct}% below the listed price</p>}
            </div>
            <div className="flex flex-wrap gap-2">
              {suggestions.map((s) => (
                <button key={s} type="button" onClick={() => setAmount(String(s / 100))} className="rounded-full border border-line bg-white px-3 py-1.5 text-[13px] hover:border-gold">
                  {formatMoney(fromMinor(s), currency)}
                </button>
              ))}
            </div>
            <div>
              <label htmlFor="offer-note" className="mb-1.5 block text-sm font-semibold">
                Message to seller <span className="font-normal text-ink-4">(optional)</span>
              </label>
              <textarea id="offer-note" name="note" maxLength={500} rows={2} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm" placeholder="e.g. Can collect this weekend." />
            </div>
            <ul className="space-y-1 rounded-xl bg-paper-2 p-3 text-[13px] text-ink-3">
              <li>• The seller can accept, decline{allowCounter ? " or counter" : ""} your offer.</li>
              <li>• Offers expire after {offerExpiryHours} hours if there&apos;s no reply.</li>
              <li>• If accepted, the price is reserved for you only, for a limited time.</li>
            </ul>
            <SubmitButton variant="gold" size="lg" className="w-full" pendingText="Sending…">
              Send offer
            </SubmitButton>
          </ActionForm>
        )
      }
    </Dialog>
  );
}

function ShareButton() {
  return (
    <button
      type="button"
      className={buttonClass("outline", "md", "w-full")}
      onClick={async () => {
        const url = window.location.href;
        try {
          if (navigator.share) await navigator.share({ url, title: document.title });
          else {
            await navigator.clipboard.writeText(url);
            toast.success("Link copied.");
          }
        } catch {
          /* user cancelled */
        }
      }}
    >
      <Share2 className="h-4 w-4" /> Share
    </button>
  );
}

// ---------------------------------------------------------------- contact / report / service

export function ContactSeller({ listingId, signedIn, title }: { listingId: string; signedIn: boolean; title: string }) {
  if (!signedIn)
    return (
      <Link href="/login" className={buttonClass("outline", "md", "w-full")}>
        <MessageCircle className="h-4 w-4" /> Chat with seller
      </Link>
    );
  return (
    <Dialog
      title="Message the seller"
      triggerClassName={buttonClass("outline", "md", "w-full")}
      trigger={
        <>
          <MessageCircle className="h-4 w-4" /> Chat with seller
        </>
      }
    >
      {() => (
        <ActionForm action={startConversationAction} successToast={false} className="space-y-3">
          <input type="hidden" name="listingId" value={listingId} />
          <div className="flex flex-wrap gap-2">
            {["Is this still available?", "Can you share more photos?", "Is delivery available to my city?"].map((t) => (
              <button
                key={t}
                type="button"
                className="rounded-full border border-line bg-white px-3 py-1 text-[13px] hover:border-gold"
                onClick={(e) => {
                  const ta = e.currentTarget.form?.elements.namedItem("body") as HTMLTextAreaElement | null;
                  if (ta) ta.value = t;
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <textarea name="body" required maxLength={2000} rows={4} defaultValue={`Hi! I'm interested in “${title}”.`} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm" />
          <p className="text-[12px] text-ink-4">For your safety, keep payments on Vintology. Never share passwords or OTP codes.</p>
          <SubmitButton className="w-full">Send message</SubmitButton>
        </ActionForm>
      )}
    </Dialog>
  );
}

const REASONS = ["Counterfeit or replica", "Prohibited item", "Misleading description", "Scam or fraud", "Offensive content", "Wrong category", "Other"];

export function ReportButton({ targetType, targetId, label = "Report listing" }: { targetType: string; targetId: string; label?: string }) {
  return (
    <Dialog
      title="Report"
      triggerClassName="inline-flex items-center gap-1.5 text-[13px] text-ink-4 hover:text-danger"
      trigger={
        <>
          <Flag className="h-3.5 w-3.5" /> {label}
        </>
      }
    >
      {(close) => (
        <ActionForm action={reportAction} resetOnSuccess onSuccess={close} className="space-y-3">
          <input type="hidden" name="targetType" value={targetType} />
          <input type="hidden" name="targetId" value={targetId} />
          <select name="reason" required className="w-full rounded-xl border border-line bg-white px-3 py-2.5 text-sm">
            {REASONS.map((r) => (
              <option key={r}>{r}</option>
            ))}
          </select>
          <textarea name="details" maxLength={2000} rows={3} placeholder="Anything our team should know (optional)" className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm" />
          <SubmitButton variant="danger" className="w-full">
            Submit report
          </SubmitButton>
        </ActionForm>
      )}
    </Dialog>
  );
}

export function ServiceRequestForm({ listingId, currency, signedIn, isOwner }: { listingId: string; currency: string; signedIn: boolean; isOwner: boolean }) {
  if (isOwner) return <p className="rounded-2xl bg-gold-wash p-4 text-sm">This is your service.</p>;
  if (!signedIn)
    return (
      <Link href="/login" className={buttonClass("primary", "lg", "w-full")}>
        Sign in to request this service
      </Link>
    );
  return (
    <ActionForm action={requestServiceAction} resetOnSuccess redirectTo="/account/services" className="space-y-3">
      <input type="hidden" name="listingId" value={listingId} />
      <label className="block text-sm font-semibold" htmlFor="brief">
        Describe what you need
      </label>
      <textarea id="brief" name="brief" required minLength={20} maxLength={3000} rows={4} className="w-full rounded-xl border border-line bg-white px-3 py-2 text-sm" placeholder="Scope, measurements, deadlines, references…" />
      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="budget">
            Budget ({currencySymbol(currency)}, optional)
          </label>
          <input id="budget" name="budget" inputMode="decimal" className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm" />
        </div>
        <div>
          <label className="mb-1 block text-[13px] font-medium" htmlFor="preferredDate">
            Preferred date
          </label>
          <input id="preferredDate" name="preferredDate" type="date" className="h-10 w-full rounded-xl border border-line bg-white px-3 text-sm" />
        </div>
      </div>
      <SubmitButton size="lg" className="w-full">
        Request a quote
      </SubmitButton>
    </ActionForm>
  );
}

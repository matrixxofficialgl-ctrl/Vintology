"use client";

import { useState } from "react";
import { Check, Repeat, X } from "lucide-react";
import { ActionForm, FieldError, SubmitButton } from "@/components/ui/action-form";
import { checkoutOfferAction, respondOfferAction } from "@/app/actions/shop";
import { buttonClass } from "@/components/ui/primitives";
import { currencySymbol } from "@/lib/money";

export function RespondButtons({ offerId, canCounter, canRespond, canCancel, currentLabel, currency }: { offerId: string; canCounter: boolean; canRespond: boolean; canCancel: boolean; currentLabel: string; currency: string }) {
  const [counter, setCounter] = useState(false);
  return (
    <div className="space-y-3">
      {canRespond && (
        <div className="flex flex-wrap gap-2">
          <ActionForm action={respondOfferAction} confirm={`Accept ${currentLabel}? This locks the price for the buyer.`}>
            <input type="hidden" name="offerId" value={offerId} />
            <input type="hidden" name="type" value="ACCEPT" />
            <SubmitButton variant="primary"><Check className="h-4 w-4" /> Accept {currentLabel}</SubmitButton>
          </ActionForm>
          {canCounter && (
            <button type="button" className={buttonClass("gold")} onClick={() => setCounter((c) => !c)} aria-expanded={counter}>
              <Repeat className="h-4 w-4" /> Counter
            </button>
          )}
          <ActionForm action={respondOfferAction} confirm="Decline this offer? The negotiation will end.">
            <input type="hidden" name="offerId" value={offerId} />
            <input type="hidden" name="type" value="REJECT" />
            <SubmitButton variant="outline"><X className="h-4 w-4" /> Decline</SubmitButton>
          </ActionForm>
        </div>
      )}
      {counter && (
        <ActionForm action={respondOfferAction} className="flex flex-wrap items-start gap-2 rounded-2xl border border-gold/40 bg-gold-wash p-4" onSuccess={() => setCounter(false)}>
          <input type="hidden" name="offerId" value={offerId} />
          <input type="hidden" name="type" value="COUNTER" />
          <div className="min-w-48 flex-1">
            <label htmlFor="counter-amount" className="mb-1 block text-sm font-semibold">Your counter ({currencySymbol(currency)} per item)</label>
            <input id="counter-amount" name="amount" inputMode="decimal" required autoFocus className="h-11 w-full rounded-xl border border-line bg-white px-3 text-lg tabular-nums" />
            <FieldError name="amount" />
          </div>
          <SubmitButton variant="primary" className="mt-6">Send counter</SubmitButton>
        </ActionForm>
      )}
      {canCancel && (
        <ActionForm action={respondOfferAction} confirm="Withdraw your offer?">
          <input type="hidden" name="offerId" value={offerId} />
          <input type="hidden" name="type" value="CANCEL" />
          <button className="text-sm text-ink-3 underline hover:text-danger">Withdraw offer</button>
        </ActionForm>
      )}
    </div>
  );
}

export function CheckoutOfferButton({ offerId, label }: { offerId: string; label: string }) {
  return (
    <ActionForm action={checkoutOfferAction} successToast={false}>
      <input type="hidden" name="offerId" value={offerId} />
      <SubmitButton variant="gold" size="lg" className="w-full sm:w-auto">{label}</SubmitButton>
    </ActionForm>
  );
}

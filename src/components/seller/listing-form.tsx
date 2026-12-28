"use client";

import { useState, useTransition, useActionState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { ImagePlus, Loader2, Plus, Trash2, X, ArrowLeft, ArrowRight, Handshake, Info } from "lucide-react";
import { toast } from "sonner";
import { saveListingAction } from "@/app/actions/seller";
import { buttonClass } from "@/components/ui/primitives";
import { CONDITIONS, CONDITION_LABEL } from "@/schemas/listing";
import { cn } from "@/lib/utils";

import type { ListingFormValue } from "./listing-values";
export type { ListingFormValue };

const input = "h-11 w-full rounded-xl border border-line bg-white px-3 text-sm focus:border-gold focus:outline-none";
const DELIVERY = [
  ["DELIVERY", "Home delivery"],
  ["COLLECTION", "Buyer collects"],
  ["ONLINE", "Online / remote"],
  ["ON_SITE", "On-site visit"],
] as const;

type Cat = { id: string; name: string; depth: number; parentId: string | null };

export function ListingForm({
  initial,
  listingId,
  categories,
  brands,
  cities,
  steps = false,
  returnTo,
}: {
  initial: ListingFormValue;
  listingId?: string;
  categories: Cat[];
  brands: { id: string; name: string }[];
  cities: string[];
  steps?: boolean;
  returnTo?: string;
}) {
  const [v, setV] = useState(initial);
  const [step, setStep] = useState(0);
  const [uploading, setUploading] = useState(false);
  const [state, formAction] = useActionState(saveListingAction, null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const errors = state && !state.ok ? (state.fieldErrors ?? {}) : {};
  const err = (k: string) => errors[k]?.[0];

  useEffect(() => {
    if (state && !state.ok) toast.error(state.error);
  }, [state]);

  const set = <K extends keyof ListingFormValue>(k: K, val: ListingFormValue[K]) => setV((s) => ({ ...s, [k]: val }));
  const isService = v.kind === "SERVICE";
  const isClassified = v.kind === "CLASSIFIED";

  async function upload(files: FileList | null) {
    if (!files?.length) return;
    setUploading(true);
    try {
      for (const f of Array.from(files).slice(0, 10 - v.images.length)) {
        const fd = new FormData();
        fd.append("file", f);
        const res = await fetch("/api/uploads", { method: "POST", body: fd });
        const json = await res.json();
        if (!res.ok) {
          toast.error(json.error ?? "Upload failed.");
          continue;
        }
        setV((s) => ({ ...s, images: [...s.images, json.url] }));
      }
    } finally {
      setUploading(false);
    }
  }

  function submit(asDraft: boolean) {
    const nn = (x: string) => (x.trim() === "" ? null : x.trim());
    const payload = {
      kind: v.kind,
      title: v.title,
      description: v.description,
      categoryId: v.categoryId,
      brandId: v.brandId || null,
      condition: isService ? "NEW" : v.condition,
      currency: v.currency,
      price: v.price,
      salePrice: nn(v.salePrice),
      city: v.city || undefined,
      deliveryOptions: v.deliveryOptions,
      returnPolicy: v.returnPolicy || undefined,
      specs: v.specs.filter((s) => s.name.trim() && s.value.trim()),
      images: v.images,
      variants: v.variants.map((x) => ({ id: x.id, name: x.name || "Default", sku: x.sku, price: nn(x.price), stock: x.stock || "0" })),
      bargain: {
        enabled: v.bargain.enabled,
        minAcceptable: nn(v.bargain.minAcceptable),
        autoAcceptAt: nn(v.bargain.autoAcceptAt),
        autoRejectBelow: nn(v.bargain.autoRejectBelow),
        offerExpiryHours: v.bargain.offerExpiryHours,
        maxRounds: v.bargain.maxRounds,
        allowCounter: v.bargain.allowCounter,
      },
      service: isService ? { ...v.service, availability: v.service.availability || undefined, deliveryDays: v.service.deliveryDays || undefined } : undefined,
      classified: isClassified ? v.classified : undefined,
      submit: !asDraft,
    };
    const fd = new FormData();
    fd.set("payload", JSON.stringify(payload));
    if (listingId) fd.set("listingId", listingId);
    if (returnTo) fd.set("returnTo", returnTo);
    start(() => formAction(fd));
  }

  const sections = [
    { key: "basics", title: "What are you listing?" },
    { key: "photos", title: "Photos" },
    { key: "price", title: isService ? "Pricing & availability" : "Price, stock & delivery" },
    { key: "bargain", title: "Bargaining" },
  ];
  const show = (i: number) => !steps || step === i;

  return (
    <div className="space-y-6">
      {steps && (
        <ol className="flex gap-2" aria-label="Progress">
          {sections.map((s, i) => (
            <li key={s.key} className="flex-1">
              <button type="button" onClick={() => setStep(i)} className={cn("w-full border-t-4 pt-2 text-left text-[12px] font-medium", i <= step ? "border-gold text-ink" : "border-line text-ink-4")}>
                {i + 1}. {s.title}
              </button>
            </li>
          ))}
        </ol>
      )}

      {show(0) && (
        <section className="card space-y-4 p-6">
          <h2 className="text-2xl font-semibold">{sections[0].title}</h2>
          <Field label="Title" error={err("title")} hint="Be specific: brand, model, size, colour.">
            <input className={input} value={v.title} maxLength={120} onChange={(e) => set("title", e.target.value)} placeholder={isService ? "e.g. Bespoke wedding sherwani tailoring" : "e.g. Vintage Seiko 5 automatic, 1978"} />
          </Field>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Category" error={err("categoryId")}>
              <select className={input} value={v.categoryId} onChange={(e) => set("categoryId", e.target.value)}>
                <option value="">Choose a category</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {"  ".repeat(c.depth)}
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            {!isService && (
              <Field label="Condition" error={err("condition")}>
                <select className={input} value={v.condition} onChange={(e) => set("condition", e.target.value as ListingFormValue["condition"])}>
                  {CONDITIONS.map((c) => (
                    <option key={c} value={c}>{CONDITION_LABEL[c]}</option>
                  ))}
                </select>
              </Field>
            )}
            {!isService && brands.length > 0 && (
              <Field label="Brand (optional)">
                <select className={input} value={v.brandId} onChange={(e) => set("brandId", e.target.value)}>
                  <option value="">No brand / other</option>
                  {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
                </select>
              </Field>
            )}
            <Field label="City" error={err("city")}>
              <select className={input} value={v.city} onChange={(e) => set("city", e.target.value)}>
                <option value="">Choose a city</option>
                {cities.map((c) => <option key={c}>{c}</option>)}
              </select>
            </Field>
          </div>
          <Field label="Description" error={err("description")}>
            <textarea className={cn(input, "h-auto py-2")} rows={7} maxLength={5000} value={v.description} onChange={(e) => set("description", e.target.value)} placeholder="Condition details, what's included, measurements, history…" />
          </Field>
          {!isService && (
            <div>
              <p className="mb-2 text-sm font-medium">Specifications (optional)</p>
              <div className="space-y-2">
                {v.specs.map((s, i) => (
                  <div key={i} className="flex gap-2">
                    <input className={input} aria-label={`Specification ${i + 1} name`} placeholder="e.g. Material" value={s.name} onChange={(e) => set("specs", v.specs.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                    <input className={input} aria-label={`Specification ${i + 1} value`} placeholder="e.g. Stainless steel" value={s.value} onChange={(e) => set("specs", v.specs.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} />
                    <button type="button" aria-label="Remove spec" onClick={() => set("specs", v.specs.filter((_, j) => j !== i))} className="px-2 text-ink-4 hover:text-danger"><X className="h-4 w-4" /></button>
                  </div>
                ))}
                {v.specs.length < 30 && <button type="button" onClick={() => set("specs", [...v.specs, { name: "", value: "" }])} className="text-sm font-medium text-gold-ink">+ Add specification</button>}
              </div>
            </div>
          )}
        </section>
      )}

      {show(1) && (
        <section className="card space-y-4 p-6">
          <h2 className="text-2xl font-semibold">{sections[1].title}</h2>
          <p className="text-sm text-ink-3">Up to 10 photos. The first is your cover. JPG, PNG or WebP, max 5 MB each.</p>
          <div className="grid grid-cols-3 gap-3 sm:grid-cols-5">
            {v.images.map((url, i) => (
              <div key={url} className="group relative aspect-square overflow-hidden rounded-2xl border border-line bg-paper-2">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={url} alt="" className="h-full w-full object-cover" />
                {i === 0 && <span className="absolute left-1.5 top-1.5 rounded-full bg-ink/80 px-2 py-0.5 text-[10px] font-semibold text-gold-2">Cover</span>}
                <div className="absolute inset-x-0 bottom-0 flex justify-between bg-gradient-to-t from-ink/70 p-1.5 opacity-0 transition group-hover:opacity-100 group-focus-within:opacity-100">
                  <button type="button" aria-label="Move left" disabled={i === 0} onClick={() => { const a = [...v.images]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; set("images", a); }} className="rounded-full bg-white/90 p-1 disabled:opacity-30"><ArrowLeft className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label="Remove photo" onClick={() => set("images", v.images.filter((_, j) => j !== i))} className="rounded-full bg-white/90 p-1 text-danger"><Trash2 className="h-3.5 w-3.5" /></button>
                  <button type="button" aria-label="Move right" disabled={i === v.images.length - 1} onClick={() => { const a = [...v.images]; [a[i + 1], a[i]] = [a[i], a[i + 1]]; set("images", a); }} className="rounded-full bg-white/90 p-1 disabled:opacity-30"><ArrowRight className="h-3.5 w-3.5" /></button>
                </div>
              </div>
            ))}
            {v.images.length < 10 && (
              <label className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1 rounded-2xl border-2 border-dashed border-line-2 text-ink-4 hover:border-gold hover:text-gold-ink">
                {uploading ? <Loader2 className="h-6 w-6 animate-spin" /> : <ImagePlus className="h-6 w-6" />}
                <span className="text-[12px]">{uploading ? "Uploading…" : "Add photos"}</span>
                <input type="file" accept="image/jpeg,image/png,image/webp,image/gif" multiple className="sr-only" disabled={uploading} onChange={(e) => { upload(e.target.files); e.target.value = ""; }} />
              </label>
            )}
          </div>
          {err("images") && <p className="text-[13px] text-danger">{err("images")}</p>}
        </section>
      )}

      {show(2) && (
        <section className="card space-y-5 p-6">
          <h2 className="text-2xl font-semibold">{sections[2].title}</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Currency" error={err("currency")} hint="Buyers are charged in this currency.">
              <select className={input} value={v.currency} onChange={(e) => set("currency", e.target.value)}>
                <option value="PKR">PKR — Pakistani Rupee</option>
                <option value="USD">USD — US Dollar</option>
                <option value="CAD">CAD — Canadian Dollar</option>
                <option value="GBP">GBP — British Pound</option>
              </select>
            </Field>
            <Field label={`Price (${v.currency})`} error={err("price")}>
              <input className={input} inputMode="decimal" value={v.price} onChange={(e) => set("price", e.target.value)} placeholder="12,000" />
            </Field>
            {!isClassified && (
              <Field label="Sale price (optional)" error={err("salePrice")} hint="Shown as a discount from the price.">
                <input className={input} inputMode="decimal" value={v.salePrice} onChange={(e) => set("salePrice", e.target.value)} />
              </Field>
            )}
            {isService && (
              <>
                <Field label="Pricing model">
                  <select className={input} value={v.service.pricingModel} onChange={(e) => set("service", { ...v.service, pricingModel: e.target.value as ListingFormValue["service"]["pricingModel"] })}>
                    <option value="STARTING_AT">Starting at</option>
                    <option value="FIXED">Fixed price</option>
                    <option value="NEGOTIABLE">Negotiable</option>
                  </select>
                </Field>
                <Field label="Typical turnaround (days)">
                  <input className={input} inputMode="numeric" value={v.service.deliveryDays} onChange={(e) => set("service", { ...v.service, deliveryDays: e.target.value })} />
                </Field>
                <Field label="Availability" hint="e.g. Mon–Sat, 10am–7pm">
                  <input className={input} value={v.service.availability} onChange={(e) => set("service", { ...v.service, availability: e.target.value })} />
                </Field>
              </>
            )}
          </div>

          {!isService && (
            <div>
              <p className="mb-2 text-sm font-medium">Options & stock</p>
              <div className="space-y-2">
                <div className="hidden grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,.7fr)_auto] gap-2 text-[12px] text-ink-4 sm:grid">
                  <span>Option name</span><span>SKU</span><span>Price override</span><span>Stock</span><span />
                </div>
                {v.variants.map((x, i) => (
                  <div key={i} className="grid grid-cols-2 gap-2 sm:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,.7fr)_auto]">
                    <input className={input} aria-label="Option name" placeholder="e.g. Large / Black" value={x.name} onChange={(e) => set("variants", v.variants.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
                    <input className={input} aria-label="SKU" value={x.sku} onChange={(e) => set("variants", v.variants.map((y, j) => (j === i ? { ...y, sku: e.target.value } : y)))} />
                    <input className={input} aria-label="Price override" placeholder="Same as price" inputMode="decimal" value={x.price} onChange={(e) => set("variants", v.variants.map((y, j) => (j === i ? { ...y, price: e.target.value } : y)))} />
                    <input className={input} aria-label="Stock" inputMode="numeric" value={x.stock} onChange={(e) => set("variants", v.variants.map((y, j) => (j === i ? { ...y, stock: e.target.value } : y)))} />
                    <button type="button" aria-label="Remove option" disabled={v.variants.length === 1} onClick={() => set("variants", v.variants.filter((_, j) => j !== i))} className="px-2 text-ink-4 hover:text-danger disabled:opacity-30"><Trash2 className="h-4 w-4" /></button>
                  </div>
                ))}
                {Object.keys(errors).some((k) => k.startsWith("variants")) && <p className="text-[13px] text-danger">{Object.entries(errors).find(([k]) => k.startsWith("variants"))?.[1][0]}</p>}
                {v.variants.length < 50 && (
                  <button type="button" onClick={() => set("variants", [...v.variants, { name: "", sku: `SKU-${Math.random().toString(36).slice(2, 8).toUpperCase()}`, price: "", stock: "1" }])} className="inline-flex items-center gap-1 text-sm font-medium text-gold-ink">
                    <Plus className="h-4 w-4" /> Add option (size, colour…)
                  </button>
                )}
              </div>
            </div>
          )}

          <fieldset>
            <legend className="mb-2 text-sm font-medium">{isService ? "Where do you work?" : "Delivery options"}</legend>
            <div className="flex flex-wrap gap-2">
              {DELIVERY.filter(([k]) => (isService ? k === "ONLINE" || k === "ON_SITE" : k === "DELIVERY" || k === "COLLECTION")).map(([k, label]) => {
                const on = v.deliveryOptions.includes(k);
                return (
                  <label key={k} className={cn("cursor-pointer rounded-full border px-4 py-2 text-sm focus-within:ring-2 focus-within:ring-gold-ink focus-within:ring-offset-2", on ? "border-ink bg-ink text-paper" : "border-line bg-white")}>
                    <input
                      type="checkbox"
                      className="sr-only"
                      checked={on}
                      onChange={() => {
                        const next = on ? v.deliveryOptions.filter((x) => x !== k) : [...v.deliveryOptions, k];
                        setV((s) => ({ ...s, deliveryOptions: next, ...(isService ? { service: { ...s.service, isOnline: next.includes("ONLINE"), isOnSite: next.includes("ON_SITE") } } : {}) }));
                      }}
                    />
                    {label}
                  </label>
                );
              })}
            </div>
            {err("deliveryOptions") && <p className="mt-1 text-[13px] text-danger">{err("deliveryOptions")}</p>}
          </fieldset>
          {!isService && (
            <Field label="Return policy (optional)" hint="Leave blank to use your store policy.">
              <input className={input} value={v.returnPolicy} maxLength={1000} onChange={(e) => set("returnPolicy", e.target.value)} placeholder="e.g. 7-day returns if unused" />
            </Field>
          )}
          {isClassified && (
            <Field label="How should buyers contact you?">
              <select className={input} value={v.classified.contactPreference} onChange={(e) => set("classified", { ...v.classified, contactPreference: e.target.value as ListingFormValue["classified"]["contactPreference"] })}>
                <option value="CHAT">Vintology chat only (recommended)</option>
                <option value="BOTH">Chat and phone</option>
                <option value="PHONE">Phone</option>
              </select>
            </Field>
          )}
        </section>
      )}

      {show(3) && (
        <section className="card space-y-5 p-6">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="flex items-center gap-2 text-2xl font-semibold"><Handshake className="h-6 w-6 text-gold" /> Accept offers</h2>
              <p className="text-sm text-ink-3">Let buyers propose a price. You control every rule below.</p>
            </div>
            <label className="tap relative inline-flex shrink-0 cursor-pointer items-center">
              <input type="checkbox" className="peer sr-only" checked={v.bargain.enabled} onChange={(e) => set("bargain", { ...v.bargain, enabled: e.target.checked })} aria-label="Enable offers" />
              <span className="h-7 w-12 rounded-full bg-line-2 transition peer-checked:bg-gold" />
              <span className="absolute left-1 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-5" />
            </label>
          </div>
          {v.bargain.enabled && (
            <>
              <p className="flex gap-2 rounded-xl bg-info-wash p-3 text-[13px] text-info">
                <Info className="h-4 w-4 shrink-0" /> These thresholds are private. Buyers never see your minimum or automatic rules.
              </p>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Field label={`Minimum acceptable (${v.currency})`} error={err("bargain.minAcceptable")} hint="Lowest price you'd consider.">
                  <input className={input} inputMode="decimal" value={v.bargain.minAcceptable} onChange={(e) => set("bargain", { ...v.bargain, minAcceptable: e.target.value })} />
                </Field>
                <Field label="Auto-accept at or above" error={err("bargain.autoAcceptAt")} hint="Optional. Instantly accept good offers.">
                  <input className={input} inputMode="decimal" value={v.bargain.autoAcceptAt} onChange={(e) => set("bargain", { ...v.bargain, autoAcceptAt: e.target.value })} />
                </Field>
                <Field label="Auto-decline below" error={err("bargain.autoRejectBelow")} hint="Optional. Politely decline low-ball offers.">
                  <input className={input} inputMode="decimal" value={v.bargain.autoRejectBelow} onChange={(e) => set("bargain", { ...v.bargain, autoRejectBelow: e.target.value })} />
                </Field>
                <Field label="Offer expiry (hours)">
                  <input className={input} inputMode="numeric" value={v.bargain.offerExpiryHours} onChange={(e) => set("bargain", { ...v.bargain, offerExpiryHours: e.target.value })} />
                </Field>
                <Field label="Max negotiation rounds">
                  <input className={input} inputMode="numeric" value={v.bargain.maxRounds} onChange={(e) => set("bargain", { ...v.bargain, maxRounds: e.target.value })} />
                </Field>
                <label className="flex items-center gap-2 pt-6 text-sm">
                  <input type="checkbox" checked={v.bargain.allowCounter} onChange={(e) => set("bargain", { ...v.bargain, allowCounter: e.target.checked })} className="h-4 w-4 accent-[var(--color-gold)]" />
                  Allow counter-offers
                </label>
              </div>
              {err("bargain") && <p className="text-[13px] text-danger">{err("bargain")}</p>}
            </>
          )}
        </section>
      )}

      <div className="sticky bottom-16 z-10 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-paper/95 p-3 backdrop-blur md:bottom-4">
        <div className="flex gap-2">
          {steps && step > 0 && <button type="button" className={buttonClass("ghost")} onClick={() => setStep((s) => s - 1)}>Back</button>}
          <button type="button" className={buttonClass("ghost")} onClick={() => router.back()}>Cancel</button>
        </div>
        <div className="flex gap-2">
          <button type="button" disabled={pending || uploading} className={buttonClass("outline")} onClick={() => submit(true)}>Save draft</button>
          {steps && step < sections.length - 1 ? (
            <button type="button" className={buttonClass("primary")} onClick={() => setStep((s) => s + 1)}>Continue</button>
          ) : (
            <button type="button" disabled={pending || uploading} className={buttonClass("gold")} onClick={() => submit(false)}>
              {pending && <Loader2 className="h-4 w-4 animate-spin" />} {listingId ? "Save & submit" : "Publish listing"}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    // The whole field is the <label>, so the single control inside is labelled implicitly.
    <label className="block">
      <span className="mb-1 block text-[13px] font-medium">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-[12px] text-ink-4">{hint}</span>}
      {error && <span className="mt-1 block text-[13px] text-danger">{error}</span>}
    </label>
  );
}

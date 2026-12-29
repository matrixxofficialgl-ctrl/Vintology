import type { Metadata } from "next";
import { pageMetadata } from "@/domain/seo";
import { Banknote, Camera, Handshake, ShieldCheck, Store, Wrench } from "lucide-react";
import { ButtonLink } from "@/components/ui/primitives";

export const metadata: Metadata = pageMetadata({
  title: "Sell Online in Pakistan with Vintology",
  description: "List a pre-loved item in minutes, open a store or offer your services in Pakistan. Set your price, take offers on your terms and track every order.",
  path: "/sell",
  absolute: true,
});

const WAYS = [
  { icon: Camera, title: "Sell something", body: "Pre-loved or new — snap photos, set a price, done. Perfect for individuals.", href: "/sell/new", cta: "Sell an item" },
  { icon: Store, title: "Open a store", body: "A branded storefront, catalogue tools, coupons, analytics and payouts for businesses.", href: "/register?intent=vendor", cta: "Register as vendor" },
  { icon: Wrench, title: "Offer services", body: "Tailoring, repairs, design, photography and more. Receive requests and send quotes.", href: "/register?intent=service", cta: "Become a provider" },
];

export default function SellLanding() {
  return (
    <>
      <section className="bg-ink text-paper">
        <div className="container-vt py-16 text-center sm:py-24">
          <p className="text-xs font-semibold uppercase tracking-[0.3em] text-gold-2">Sell on Vintology</p>
          <h1 className="mx-auto mt-4 max-w-3xl text-balance text-5xl font-semibold leading-tight sm:text-6xl">Turn what you have into what you want.</h1>
          <p className="mx-auto mt-5 max-w-xl text-paper/70">Reach buyers across Pakistan. Accept offers on your terms, get paid securely, and let us handle buyer protection.</p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink href="/sell/new" variant="gold" size="lg">Sell something now</ButtonLink>
            <ButtonLink href="/seller-centre" size="lg" className="border border-white/30 bg-transparent">How selling works</ButtonLink>
          </div>
        </div>
      </section>
      <div className="container-vt space-y-16 py-16">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
          {WAYS.map(({ icon: Icon, title, body, href, cta }) => (
            <div key={title} className="card flex flex-col p-7">
              <Icon className="h-8 w-8 text-gold" strokeWidth={1.5} />
              <h2 className="mt-4 text-3xl font-semibold">{title}</h2>
              <p className="mt-2 flex-1 text-sm text-ink-3">{body}</p>
              <ButtonLink href={href} variant="outline" className="mt-6 self-start">{cta}</ButtonLink>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-8 md:grid-cols-3">
          {[
            { icon: Handshake, t: "Bargaining you control", d: "Set a private minimum, auto-accept and auto-decline rules. Buyers never see your thresholds." },
            { icon: ShieldCheck, t: "Protected payments", d: "Buyers pay Vintology; your earnings are released when the order completes." },
            { icon: Banknote, t: "Free to list", d: "Opening a store and standard listings are free, and we don't currently charge commission on sales." },
          ].map(({ icon: Icon, t, d }) => (
            <div key={t} className="flex gap-4">
              <Icon className="h-6 w-6 shrink-0 text-gold" />
              <div><p className="font-semibold">{t}</p><p className="text-sm text-ink-3">{d}</p></div>
            </div>
          ))}
        </div>
      </div>
    </>
  );
}

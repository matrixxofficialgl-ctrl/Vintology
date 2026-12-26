import type { Metadata } from "next";
import { ArrowRight, BadgeCheck, Handshake, Quote, ShieldCheck, Sparkles, Store, Users } from "lucide-react";
import { ButtonLink } from "@/components/ui/primitives";
import { Logo } from "@/components/layout/logo";
import { BUSINESS_LOCATION } from "@/domain/business";

export const metadata: Metadata = {
  title: { absolute: "About Vintology — our story, mission and leadership" },
  description:
    "Vintology is a marketplace where every price can be a conversation. Read our story, our principles and a message from our Founder & CEO, Syed Ali Hashim.",
  alternates: { canonical: "/about" },
  openGraph: {
    title: "About Vintology",
    description: "Discover. Bargain. Buy. Sell. — the story behind the marketplace where every price can be a conversation.",
    type: "website",
  },
};

const PROMISES = [
  { icon: Handshake, label: "Fair bargaining", value: "Sellers choose which listings take offers" },
  { icon: ShieldCheck, label: "Buyer protection", value: "Payment held until the order completes" },
  { icon: BadgeCheck, label: "Reviewed sellers", value: "Business accounts are checked by our team" },
  { icon: Users, label: "Real reviews", value: "Only from verified purchases" },
];

const PRINCIPLES = [
  {
    icon: Handshake,
    title: "Negotiation, not manipulation",
    body: "Bargaining is welcome and structured. Sellers never reveal their private floor, buyers always see the full conversation, and an agreed price is reserved for that buyer alone.",
  },
  {
    icon: ShieldCheck,
    title: "Protection by default",
    body: "Payments are held until an order completes. Every return, refund and dispute leaves a record, and our team steps in when buyer and seller can't agree.",
  },
  {
    icon: BadgeCheck,
    title: "Verified, not anonymous",
    body: "Business sellers and service providers are reviewed before they trade. Trust on Vintology is earned, not claimed.",
  },
  {
    icon: Users,
    title: "Both sides win",
    body: "Sellers keep a fair share and buyers get a fair price. Our commission is shown on every order, so there are no surprises at payout time.",
  },
  {
    icon: Sparkles,
    title: "Craft over clutter",
    body: "Clear listings, honest photos and useful search — so finding the right thing feels like discovery, not an endless scroll.",
  },
  {
    icon: Store,
    title: "Small seller, big respect",
    body: "Someone clearing out a wardrobe and a store with thousands of products work under the same fair rules and get the same tools.",
  },
];

export default function AboutPage() {
  return (
    <div className="pb-8">
      {/* Hero */}
      <section className="relative overflow-hidden bg-ink text-paper">
        {/* faint drafting grid */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 opacity-[0.07] [background-image:linear-gradient(to_right,#faf7f2_1px,transparent_1px),linear-gradient(to_bottom,#faf7f2_1px,transparent_1px)] [background-size:56px_56px]"
        />
        <div className="container-vt relative py-20 md:py-28">
          <p className="font-mono text-xs uppercase tracking-[0.3em] text-gold-2">Our story</p>
          <h1 className="mt-6 max-w-5xl text-[clamp(3rem,9vw,7.5rem)] font-normal leading-[0.98] tracking-[-0.025em]">
            <span className="block text-paper">Built for the art of the deal.</span>
            <span className="block text-[#b7bec6]">Trust in every conversation.</span>
          </h1>
          <p className="mt-10 max-w-2xl text-lg leading-8 text-paper/70 md:text-xl">
            Vintology is a marketplace where shopping feels personal again — where buyers can negotiate, sellers can tell their story, and every
            transaction is grounded in trust.
          </p>
        </div>
      </section>

      {/* Mission */}
      <section className="container-vt max-w-6xl py-16">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-2 md:items-center">
          <div>
            <p className="font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">Our mission</p>
            <h2 className="mt-3 text-4xl font-semibold">Making commerce human again.</h2>
            <p className="mt-4 leading-7 text-ink-2">
              Modern marketplaces turned buying and selling into a button press. Convenient — but impersonal. Vintology was built on a different belief:
              that a fair price is something two people agree on, not something an algorithm dictates.
            </p>
            <p className="mt-3 leading-7 text-ink-2">
              We combine the trust of a curated storefront with the flexibility of a negotiation-friendly classifieds community — established stores,
              independent sellers and local service providers, all in one place.
            </p>
          </div>
          <div className="grid grid-cols-2 gap-4">
            {PROMISES.map(({ icon: Icon, label, value }) => (
              <div key={label} className="card p-5">
                <Icon className="size-6 text-gold" aria-hidden />
                <p className="mt-3 text-xs font-semibold uppercase tracking-[0.15em] text-ink-3">{label}</p>
                <p className="mt-1 text-sm font-medium text-ink">{value}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CEO message */}
      <section id="ceo-message" className="relative scroll-mt-24 overflow-hidden border-y border-line bg-card">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_left,rgba(184,146,74,0.10),transparent_55%)]" />
        <div className="container-vt relative max-w-5xl py-16 md:py-24">
          <div className="grid grid-cols-1 gap-10 md:grid-cols-[260px_minmax(0,1fr)] md:items-start">
            <div className="mx-auto w-full max-w-[260px]">
              <div className="overflow-hidden rounded-3xl border border-line bg-paper">
                <div className="grid aspect-[4/5] place-items-center bg-gradient-to-b from-gold-wash to-paper text-center">
                  <div>
                    <div className="mx-auto grid size-24 place-items-center rounded-full bg-card shadow-md ring-1 ring-gold/40">
                      <span className="font-display text-4xl font-semibold text-gold-ink">SH</span>
                    </div>
                    <p className="mt-4 font-display text-xl font-semibold">Syed Ali Hashim</p>
                    <p className="text-xs text-ink-3">Founder &amp; CEO</p>
                  </div>
                </div>
              </div>
              <p className="mt-4 text-center text-xs text-ink-3">{BUSINESS_LOCATION}</p>
            </div>

            <div>
              <Quote className="size-10 text-gold/50" aria-hidden />
              <h2 className="mt-3 text-4xl font-semibold">A message from our CEO</h2>
              <div className="mt-6 space-y-4 leading-7 text-ink-2">
                <p>
                  <strong className="text-ink">Assalamu alaikum,</strong> and welcome to Vintology.
                </p>
                <p>
                  When I began building this platform, I kept returning to a simple truth I learned growing up around Pakistan&apos;s bazaars:{" "}
                  <em>the best deals are built on conversation, not buttons.</em> There is dignity in asking, in countering, in reaching an agreement where
                  both sides feel they have won something. Somewhere along the way, online marketplaces lost that. Vintology is our attempt to bring it back.
                </p>
                <p>
                  Any seller on Vintology can open a listing to offers. Every seller — from an individual decluttering their home to a professional vendor
                  managing thousands of products — is treated with equal respect and given the tools to succeed. A price can be a starting point, and every
                  conversation is an opportunity to build trust.
                </p>
                <p>
                  We have built this marketplace to be <strong className="text-ink">fair by design</strong>: our commission is shown on every order, our
                  payout records are auditable, and our bargaining engine keeps a full history so no one&apos;s offer is ever quietly overwritten. Trust is
                  not a feature we added — it is the foundation we built on.
                </p>
                <p>
                  I am deeply grateful to the buyers, sellers and vendors shaping this platform with us. If you ever run into a problem, an unfair outcome,
                  or an idea that could make Vintology better, my team and I want to hear it. This is not my marketplace. It is{" "}
                  <strong className="text-ink">ours</strong>.
                </p>
                <p className="font-display text-xl italic text-ink">
                  So go on — discover something beautiful, name your price, and make it yours. That is what Vintology is for.
                </p>
              </div>
              <div className="mt-8 border-t border-line pt-6">
                <p className="font-display text-2xl font-semibold">Syed Ali Hashim</p>
                <p className="text-sm text-ink-3">Founder &amp; Chief Executive Officer, Vintology</p>
                <p className="mt-1 text-xs text-ink-3">{BUSINESS_LOCATION}</p>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* Principles */}
      <section className="container-vt max-w-6xl py-16">
        <div className="text-center">
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">What we stand for</p>
          <h2 className="mt-3 text-4xl font-semibold">The Vintology principles</h2>
          <p className="mx-auto mt-3 max-w-xl text-ink-3">Six commitments that shape every decision we make.</p>
        </div>
        <div className="mt-12 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {PRINCIPLES.map(({ icon: Icon, title, body }) => (
            <div key={title} className="card p-6">
              <div className="grid size-11 place-items-center rounded-xl bg-gold-wash">
                <Icon className="size-5 text-gold-ink" aria-hidden />
              </div>
              <h3 className="mt-4 text-xl font-semibold">{title}</h3>
              <p className="mt-2 text-sm leading-6 text-ink-2">{body}</p>
            </div>
          ))}
        </div>
      </section>

      {/* Identity */}
      <section className="container-vt max-w-4xl pb-4 text-center">
        <p className="text-sm leading-6 text-ink-3">
          Vintology (vintology.shop) is a Pakistan-based online marketplace. Contact us at{" "}
          <a href="mailto:support@vintology.shop" className="underline underline-offset-2 hover:text-ink">support@vintology.shop</a> — immediate
          auto-reply, human response within 1 business day. Vintology (vintology.shop) is not affiliated with any physical store of the same name in
          Colorado, USA.
        </p>
      </section>

      {/* Call to action */}
      <section className="container-vt max-w-4xl py-16 text-center">
        <div className="mb-6 flex justify-center">
          <Logo size={48} />
        </div>
        <h2 className="text-4xl font-semibold">Ready to make your first deal?</h2>
        <p className="mx-auto mt-3 max-w-xl text-ink-3">Whether you are hunting for a find or opening a storefront, Vintology is built for you.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <ButtonLink href="/search" variant="gold" size="lg">
            Explore the marketplace <ArrowRight className="size-4" aria-hidden />
          </ButtonLink>
          <ButtonLink href="/sell" variant="outline" size="lg">
            Start selling
          </ButtonLink>
        </div>
      </section>
    </div>
  );
}

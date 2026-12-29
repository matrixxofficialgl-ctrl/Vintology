import { LockKeyhole } from "lucide-react";
import Link from "@/components/ui/link";

const BUBBLE = "w-fit max-w-[85%] rounded-2xl px-4 py-2.5 text-[15px] leading-6";

/** An example negotiation: shows how bargaining works instead of describing it. */
export function HeroOffer() {
  return (
    <figure className="w-full max-w-md rounded-3xl border border-white/15 bg-ink/70 p-5 backdrop-blur sm:p-6 lg:ml-auto">
      <figcaption className="text-sm text-paper/70">Example: how an offer works</figcaption>
      <p className="mt-3 flex items-baseline justify-between gap-4 border-b border-white/15 pb-4">
        <span className="font-display text-xl text-paper">Vintage dress watch</span>
        <span className="shrink-0 text-paper/80">Rs 18,000</span>
      </p>
      <ol className="mt-4 space-y-2.5">
        <li className={`${BUBBLE} ml-auto rounded-br-md bg-paper text-ink`}><span className="sr-only">You: </span>Would you take Rs 14,000?</li>
        <li className={`${BUBBLE} rounded-bl-md bg-white/15 text-paper`}><span className="sr-only">Seller: </span>I can do Rs 15,500.</li>
        <li className={`${BUBBLE} ml-auto rounded-br-md bg-paper text-ink`}><span className="sr-only">You: </span>Deal.</li>
      </ol>
      <p className="mt-4 flex items-center gap-3 rounded-2xl bg-gold px-4 py-3 font-medium text-ink">
        <LockKeyhole aria-hidden className="h-5 w-5 shrink-0" />
        Rs 15,500 is locked for you at checkout
      </p>
      <Link href="/bargain" className="mt-2 inline-flex min-h-11 items-center text-[15px] font-medium text-gold-2 underline underline-offset-4 hover:text-paper">
        See items open to offers
      </Link>
    </figure>
  );
}

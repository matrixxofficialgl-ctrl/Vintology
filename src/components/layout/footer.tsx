import Link from "@/components/ui/link";
import { Logo } from "./logo";
import { BUSINESS_ADDRESS } from "@/domain/business";
import { CALL_ICON, MESSAGE_ICON } from "./support-icons";

const COLS = [
  { title: "Marketplace", links: [["Shop all", "/search"], ["Categories", "/categories"], ["Classifieds", "/classifieds"], ["Services", "/services"], ["Deals", "/deals"], ["Bargain zone", "/bargain"], ["Stores", "/stores"]] },
  { title: "Sell", links: [["Sell on Vintology", "/sell"], ["Seller Centre", "/seller-centre"], ["Seller Guidelines", "/seller-guidelines"], ["Become a service provider", "/register?intent=service"]] },
  { title: "Help", links: [["Help Centre", "/help"], ["Buyer Protection", "/buyer-protection"], ["Vintology Trust", "/trust"], ["Returns Policy", "/returns-policy"], ["Shipping Policy", "/shipping-policy"], ["Contact", "/contact"], ["Get the app", "/download"]] },
  { title: "Vintology", links: [["About", "/about"], ["A message from our CEO", "/about#ceo-message"], ["Terms & Conditions", "/terms"], ["Privacy Policy", "/privacy"], ["Cookie Policy", "/cookie-policy"], ["Vintology CNC", "https://cncvintology.shop"], ["Vintology Thrift", "https://vintologythrift.store"]] },
];

export function Footer() {
  return (
    <footer className="mt-20 bg-ink pb-24 text-paper/70 lg:pb-0">
      <div className="gold-rule" />
      <div className="container-vt grid grid-cols-2 gap-x-6 gap-y-10 py-14 md:grid-cols-[minmax(0,1.4fr)_repeat(4,1fr)]">
        <div className="col-span-2 md:col-span-1">
          <Logo dark size={44} />
          <p className="mt-4 max-w-xs text-sm leading-6">Discover. Bargain. Buy. Sell. A premium marketplace for new and pre-loved goods, trusted stores and local services.</p>
        <p className="mt-3 text-sm">Official email: <a href="mailto:support@vintology.shop" className="tap inline-flex items-center text-gold-2 hover:underline">support@vintology.shop</a></p>
        <div className="mt-4 flex flex-wrap gap-2 text-sm">
          <Link href="/account/support" className="tap inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 hover:border-gold hover:text-paper">
            {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
            <img src={MESSAGE_ICON} alt="" aria-hidden width={20} height={20} className="h-5 w-5 rounded-full object-cover" />
            Message support
          </Link>
          <Link href="/contact" className="tap inline-flex items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 hover:border-gold hover:text-paper">
            {/* eslint-disable-next-line @next/next/no-img-element -- tiny static icon */}
            <img src={CALL_ICON} alt="" aria-hidden width={20} height={20} className="h-5 w-5 rounded-full object-cover" />
            Contact us
          </Link>
        </div>
        </div>
        {COLS.map((c) => (
          <div key={c.title}>
            <h2 className="mb-3 font-mono text-xs uppercase tracking-[0.22em] text-gold-2">{c.title}</h2>
            <ul className="space-y-0.5 text-sm">
              {c.links.map(([label, href]) => (
                <li key={href}>
                  <Link href={href} className="tap inline-flex items-center py-1 hover:text-paper">
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
      <div className="border-t border-white/10">
        <div className="container-vt flex flex-col gap-2 py-5 text-xs sm:flex-row sm:justify-between">
          <p>© Vintology. All rights reserved.</p>
          <p>Seller earnings released after your order completes · Seller verification badges · Buyer protection on eligible orders</p>
        </div>
        <div className="container-vt pb-5 text-xs">
          <p>
            {BUSINESS_ADDRESS} · <Link href="/contact" className="underline-offset-2 hover:underline">Registered business details</Link>
          </p>
          <p className="mt-2">Vintology (vintology.shop) is a Pakistan-based online marketplace and is not affiliated with any physical store of the same name in Colorado, USA.</p>
        </div>
      </div>
    </footer>
  );
}

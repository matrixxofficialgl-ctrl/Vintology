import Image from "next/image";

const PANEL = "relative isolate grid min-h-[22rem] grid-cols-1 overflow-hidden rounded-3xl sm:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)]";
const COPY = "flex flex-col items-start p-6 sm:p-8";
const CTA = "mt-auto inline-flex min-h-11 items-center rounded-full px-5 text-sm font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2";

/** Our two other websites, each shown in its own colours and with its own mark. */
export function SisterBrands() {
  return (
    <section aria-labelledby="sister-brands">
      <div className="mb-4">
        <h2 id="sister-brands" className="text-2xl font-semibold sm:text-[28px]">More from Vintology</h2>
        <p className="mt-0.5 text-sm text-ink-3">Two specialist businesses, each with its own website.</p>
      </div>
      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        <article className={`${PANEL} bg-black text-[#d9d0bd]`}>
          <div className={COPY}>
            <p className="flex items-center gap-3 text-lg font-semibold text-white">
              <Image src="/brand/family/cnc-seal.webp" alt="" width={48} height={48} className="h-12 w-12 rounded-full" />
              <span>Vintology <span className="text-[#dba643]">CNC</span></span>
            </p>
            <h3 className="mt-6 text-balance text-[28px] font-semibold leading-tight text-[#eccb78]">Carved wood, cut to your size</h3>
            <p className="mb-6 mt-3 text-[15px] leading-6">Relief panels, jali screens, doors and mirror frames, made to order in Lahore.</p>
            <a href="https://cncvintology.shop" className={`${CTA} bg-[#dba643] text-black hover:bg-[#eccb78] focus-visible:outline-[#eccb78]`}>Visit cncvintology.shop</a>
          </div>
          <div className="relative -order-1 h-56 sm:order-none sm:h-auto">
            <Image src="/brand/family/cnc-crane-panel.webp" alt="Concept render of a carved wooden panel with two cranes flying past the sun" fill sizes="(min-width: 1280px) 300px, (min-width: 640px) 45vw, 100vw" className="object-cover object-[50%_28%]" />
          </div>
        </article>

        <article className={`${PANEL} bg-[#f4be4b] text-[#17203f]`}>
          <div className={COPY}>
            <p className="flex items-center gap-3 text-lg font-bold">
              <ThriftMark />
              Vintology Thrift
            </p>
            <h3 className="mt-6 text-balance text-[28px] font-semibold leading-tight">Wholesale thrift, by the bale</h3>
            <p className="mb-6 mt-3 text-[15px] leading-6">Second-hand and vintage clothing for resellers and shops. Tell the team what you need and they send a quotation.</p>
            <a href="https://vintologythrift.store" className={`${CTA} bg-[#17203f] text-white hover:bg-[#26325c] focus-visible:outline-[#17203f]`}>Visit vintologythrift.store</a>
          </div>
          <Bale />
        </article>
      </div>
    </section>
  );
}

function ThriftMark() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className="h-12 w-12 shrink-0">
      <rect x="3" y="5" width="34" height="9" rx="4.5" fill="#e9ae32" />
      <rect x="1.5" y="15.5" width="37" height="9" rx="4.5" fill="#5a86c9" />
      <rect x="3" y="26" width="34" height="9" rx="4.5" fill="#c4313f" />
      <rect x="9" y="3" width="4" height="34" rx="2" fill="#17203f" />
      <rect x="27" y="3" width="4" height="34" rx="2" fill="#17203f" />
    </svg>
  );
}

/** The Thrift mark again, large, as a real bale: folded fabric held by two straps. */
function Bale() {
  return (
    <div aria-hidden className="relative -order-1 flex h-56 items-center justify-center px-8 pt-6 sm:order-none sm:h-auto sm:pl-0 sm:pr-8 sm:pt-0">
      <div className="relative flex w-full max-w-[17rem] flex-col items-center gap-1.5">
        {[["knit", "w-[92%]"], ["denim", "w-full"], ["plaid", "w-[92%]"]].map(([fabric, width]) => (
          <Image key={fabric} src={`/brand/family/thrift-${fabric}.webp`} alt="" width={384} height={170} className={`${width} h-14 rounded-full object-cover sm:h-20`} />
        ))}
        <span className="absolute -inset-y-2 left-[24%] w-[7%] rounded-full bg-[#17203f]" />
        <span className="absolute -inset-y-2 right-[24%] w-[7%] rounded-full bg-[#17203f]" />
      </div>
    </div>
  );
}

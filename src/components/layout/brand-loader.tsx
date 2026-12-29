/* eslint-disable @next/next/no-img-element -- a plain <img> keeps the loading screen free of next/image work. */

/** Branded loading screen shown while a page streams in, on desktop and mobile alike. */
export function BrandLoader() {
  return (
    <div role="status" aria-live="polite" className="flex min-h-[60vh] w-full items-center justify-center bg-paper px-6 py-16">
      <div className="flex flex-col items-center gap-5 text-center">
        <img src="/brand/vintology-logo-144.webp" alt="" width={72} height={72} className="h-16 w-16 animate-loader-mark rounded-full shadow-soft sm:h-[72px] sm:w-[72px]" />
        <span className="font-display text-xl font-semibold tracking-[0.18em] text-ink sm:text-2xl">VINTOLOGY</span>
        <span aria-hidden="true" className="relative block h-[3px] w-40 overflow-hidden rounded-full bg-gold-wash sm:w-48">
          <span className="absolute inset-y-0 left-0 block w-2/5 animate-loader-bar rounded-full bg-gold" />
        </span>
        <span className="sr-only">Loading…</span>
      </div>
    </div>
  );
}

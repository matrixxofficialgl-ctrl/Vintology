import Link from "next/link";
import { buttonClass } from "@/components/ui/primitives";

export default function NotFound() {
  return (
    <main className="grid min-h-[70vh] place-items-center px-6 py-20 text-center">
      <div>
        <p className="text-xs font-semibold uppercase tracking-[0.25em] text-gold-ink">404</p>
        <h1 className="mt-3 text-5xl font-semibold">We couldn&apos;t find that page</h1>
        <p className="mx-auto mt-3 max-w-md text-ink-3">The link may be broken, or the listing may have been sold or removed.</p>
        <div className="mt-8 flex justify-center gap-3">
          <Link href="/" className={buttonClass("primary")}>Go home</Link>
          <Link href="/search" className={buttonClass("outline")}>Browse listings</Link>
        </div>
      </div>
    </main>
  );
}

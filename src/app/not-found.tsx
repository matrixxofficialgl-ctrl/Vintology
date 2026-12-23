import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { buttonClass } from "@/components/ui/primitives";

export const metadata: Metadata = { title: "Page not found", robots: { index: false, follow: false } };

export default function NotFound() {
  return (
    <main className="grid min-h-[70vh] place-items-center px-6 py-20 text-center">
      <div>
        <p className="font-mono text-xs uppercase tracking-[0.25em] text-gold-ink">404</p>
        <h1 className="mt-3 text-5xl font-semibold">We couldn&apos;t find that page</h1>
        <p className="mx-auto mt-3 max-w-md text-ink-3">The link may be broken, or the listing may have been sold or removed.</p>
        <Suspense fallback={<div className="mt-8 h-11" />}>
          <Actions />
        </Suspense>
      </div>
    </main>
  );
}

// Rendered per request (not prerendered) so the page carries the per-request CSP nonce (cf/worker.mjs).
async function Actions() {
  await connection();
  return (
    <div className="mt-8 flex justify-center gap-3">
      <Link href="/" className={buttonClass("primary")}>Go home</Link>
      <Link href="/search" className={buttonClass("outline")}>Browse listings</Link>
    </div>
  );
}

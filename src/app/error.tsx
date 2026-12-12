"use client";

import { buttonClass } from "@/components/ui/primitives";

export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="grid min-h-[60vh] place-items-center px-6 py-20 text-center">
      <div>
        <h1 className="text-4xl font-semibold">Something went wrong</h1>
        <p className="mx-auto mt-3 max-w-md text-ink-3">Please try again. If the problem continues, contact support.</p>
        <button onClick={reset} className={buttonClass("primary", "md", "mt-8")}>Try again</button>
      </div>
    </main>
  );
}

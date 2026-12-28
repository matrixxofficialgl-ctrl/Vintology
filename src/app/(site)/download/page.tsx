import type { Metadata } from "next";
import { Home, ShieldCheck, Smartphone } from "lucide-react";

export const metadata: Metadata = {
  title: "Get the Vintology App",
  description:
    "Add Vintology to your phone's home screen from your browser and open it like an app.",
  alternates: { canonical: "/download" },
  openGraph: {
    title: "Get the Vintology App",
    description: "Add Vintology to your phone's home screen and open it like an app.",
    type: "website",
  },
};

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-semibold">Get the Vintology app</h1>
      <p className="mt-3 text-base opacity-80">
        Keep the full marketplace one tap away on your phone.
      </p>

      <section className="mt-10 rounded-2xl border border-line bg-card p-6">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Home aria-hidden className="h-5 w-5" /> Add Vintology to your home screen
        </h2>
        <p className="mt-2 text-sm opacity-80">
          It opens like an app and there is nothing to download.
        </p>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm opacity-80">
          <li>Open vintology.shop in Chrome (Android) or Safari (iPhone).</li>
          <li>Tap the browser menu (⋮ or Share).</li>
          <li>
            Choose <strong>Add to Home screen</strong> / <strong>Install app</strong>. The shortcut is named{" "}
            <strong>Vintology</strong>.
          </li>
        </ol>
      </section>

      <section className="mt-6 rounded-2xl border border-line bg-card p-6">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Smartphone aria-hidden className="h-5 w-5" /> Android app file (APK)
        </h2>
        <p className="mt-2 text-sm opacity-80">The Android app isn&apos;t available to download yet. Use the home screen shortcut for now.</p>
        <p className="mt-4 flex items-start gap-2 text-sm opacity-80">
          <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          When it is ready, download it only from vintology.shop. We will never ask you to install it from another website or a message link.
        </p>
      </section>
    </main>
  );
}

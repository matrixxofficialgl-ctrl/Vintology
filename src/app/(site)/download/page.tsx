import type { Metadata } from "next";
import { Download, Home, ShieldCheck, Smartphone } from "lucide-react";

export const metadata: Metadata = {
  title: "Download the Vintology Android App",
  description:
    "Download the Vintology Android app (APK) for direct install, or add Vintology to your home screen from your browser.",
  alternates: { canonical: "/download" },
  openGraph: {
    title: "Download the Vintology Android App",
    description: "Get Vintology on your Android phone — direct APK download or Add to Home Screen.",
    type: "website",
  },
};

export default function Page() {
  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-12 sm:px-6">
      <h1 className="text-3xl font-semibold">Get the Vintology app</h1>
      <p className="mt-3 text-base opacity-80">
        Install Vintology on your Android phone for the full marketplace — discover, bargain, buy and sell.
      </p>

      <section className="mt-10 rounded-2xl border border-white/10 p-6">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Smartphone aria-hidden className="h-5 w-5" /> Android app (APK)
        </h2>
        <p className="mt-2 text-sm opacity-80">
          Download the official Vintology APK and install it directly. Version 1.0.0.
        </p>
        <a
          href="/downloads/vintology.apk"
          download="vintology.apk"
          className="mt-5 inline-flex items-center gap-2 rounded-full bg-gold px-6 py-3 font-semibold text-black hover:opacity-90"
        >
          <Download aria-hidden className="h-5 w-5" /> Download Android App
        </a>
        <ol className="mt-6 list-decimal space-y-2 pl-5 text-sm opacity-80">
          <li>Tap the download button above.</li>
          <li>Open the downloaded <strong>vintology.apk</strong> file.</li>
          <li>
            If Android asks, allow installs from your browser for this one time
            (Settings → Install unknown apps), then tap Install.
          </li>
          <li>Open Vintology from your home screen and sign in.</li>
        </ol>
        <p className="mt-4 flex items-start gap-2 text-sm opacity-80">
          <ShieldCheck aria-hidden className="mt-0.5 h-4 w-4 shrink-0" />
          Only download the app from vintology.shop. We will never ask you to install it from another website or a
          message link.
        </p>
      </section>

      <section className="mt-6 rounded-2xl border border-white/10 p-6">
        <h2 className="flex items-center gap-2 text-xl font-semibold">
          <Home aria-hidden className="h-5 w-5" /> Add to Home Screen (no download)
        </h2>
        <p className="mt-2 text-sm opacity-80">
          Prefer not to install an APK? Add the Vintology shortcut to your home screen:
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
    </main>
  );
}

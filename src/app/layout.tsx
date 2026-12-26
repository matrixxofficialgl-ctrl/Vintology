import type { Metadata, Viewport } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import { Toaster } from "sonner";
import Script from "next/script";
import "./globals.css";
import { JsonLd } from "@/components/seo/json-ld";
import { organizationJsonLd } from "@/domain/seo";

// Editorial type: transitional serif headlines, humanist sans body, mono labels.
const display = Newsreader({ subsets: ["latin"], weight: ["400", "500"], style: ["normal", "italic"], variable: "--font-newsreader", display: "swap" });
const sans = IBM_Plex_Sans({ subsets: ["latin"], weight: ["400", "500", "600", "700"], variable: "--font-plex-sans", display: "swap" });
const mono = IBM_Plex_Mono({ subsets: ["latin"], weight: ["400", "500"], variable: "--font-plex-mono", display: "swap" });

const APP_URL = process.env.APP_URL ?? "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(APP_URL),
  title: { default: "Vintology — Discover. Bargain. Buy. Sell.", template: "%s · Vintology" },
  description: "Vintology is a premium marketplace to discover, bargain, buy and sell — new and pre-loved products, classifieds, trusted stores and local services.",
  applicationName: "Vintology",
  appleWebApp: { capable: true, title: "Vintology", statusBarStyle: "black-translucent" },
  // Static file in /public (served by the CDN without running the Worker). As
  // app/icon.png it was a Worker route costing ~170 ms CPU per request (AUD-04).
  icons: { icon: [{ url: "/icon.png", type: "image/png", sizes: "512x512" }], apple: [{ url: "/icon.png", sizes: "512x512" }] },
  openGraph: { type: "website", siteName: "Vintology", images: ["/brand/vintology-logo.png"] },
  twitter: { card: "summary_large_image" },
  // No canonical here: a root-layout canonical would claim every page that
  // forgets its own is the homepage. Each indexable page sets its own.
};

export const viewport: Viewport = {
  themeColor: "#0f0e0c",
  width: "device-width",
  initialScale: 1,
};

const GA_MEASUREMENT_ID = "G-RZ5DQN92FZ";

// Cloudflare Web Analytics token (Phase 6E). Public — safe in client bundle.
const CF_ANALYTICS_TOKEN = process.env.NEXT_PUBLIC_CF_ANALYTICS_TOKEN;

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="en" className={`${display.variable} ${sans.variable} ${mono.variable}`}>
      <head>
        {CF_ANALYTICS_TOKEN && (
          <script
            defer
            src="https://static.cloudflareinsights.com/beacon.min.js"
            data-cf-beacon={JSON.stringify({ token: CF_ANALYTICS_TOKEN })}
          />
        )}
      </head>
      <body className="min-h-dvh">
        <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`} strategy="afterInteractive" />
        <Script id="google-analytics" strategy="afterInteractive">
          {`window.dataLayer = window.dataLayer || []; function gtag(){dataLayer.push(arguments);} gtag('js', new Date()); gtag('config', '${GA_MEASUREMENT_ID}');`}
        </Script>
        <JsonLd data={organizationJsonLd()} />
        {children}
        <Toaster position="top-center" richColors closeButton toastOptions={{ style: { fontFamily: "var(--font-plex-sans)" } }} />
      </body>
    </html>
  );
}

import type { NextConfig } from "next";

const isDev = process.env.NODE_ENV !== "production";
// Cloudflare Workers build (scripts/cf-build.mjs). OpenNext does not support Cache
// Components on workerd yet (requests hang), so that build renders per request.
const cloudflareBuild = process.env.VT_RUNTIME === "cloudflare";

// Content Security Policy for non-Worker runtimes (next dev / next start).
// On Cloudflare, cf/worker.mjs replaces it on every HTML response with a
// stricter per-request nonce policy (no 'unsafe-inline' for scripts).
// Keep the two in step.
// Google sign-in (Firebase Auth popup), only when configured. Mirrors cf/worker.mjs.
const firebaseAuthDomain = (process.env.FIREBASE_AUTH_DOMAIN ?? "").trim();
const google = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(firebaseAuthDomain);

// Turnstile widget is loaded only when NEXT_PUBLIC_TURNSTILE_SITE_KEY is set.
const turnstile = !!process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;

// Google Analytics, loaded only after a visitor agrees; mirrors cf/worker.mjs.
const gaSend = " https://www.googletagmanager.com https://*.google-analytics.com";

const csp = [
  "default-src 'self'",
  [
    "script-src 'self' 'unsafe-inline'",
    isDev ? " 'unsafe-eval'" : "",
    google ? " https://apis.google.com" : "",
    turnstile ? " https://challenges.cloudflare.com" : "",
    // Cloudflare Web Analytics beacon (root layout); mirrors cf/worker.mjs.
    " https://static.cloudflareinsights.com https://www.googletagmanager.com/gtag/js",
  ].join(""),
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https://challenges.cloudflare.com" + gaSend,
  "font-src 'self' data:",
  [
    "connect-src 'self'",
    isDev ? " ws:" : "",
    google ? " https://identitytoolkit.googleapis.com https://securetoken.googleapis.com" : "",
    turnstile ? " https://challenges.cloudflare.com" : "",
    " https://cloudflareinsights.com",
    gaSend,
  ].join(""),
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self' https://getsafepay.com https://sandbox.api.getsafepay.com https://checkout.stripe.com",
  "object-src 'none'",
  // 'none' must stand alone; combining it with sources can block the frames.
  `frame-src ${[google ? `https://${firebaseAuthDomain}` : "", turnstile ? "https://challenges.cloudflare.com" : ""].filter(Boolean).join(" ") || "'none'"}`,
].join("; ");

const staging = process.env.VT_ENV === "staging";

const securityHeaders = [
  // Staging must never be indexed (the Cloudflare Worker sets this too; this
  // covers the AWS/Node runtime where there is no Worker in front).
  ...(staging ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : []),
  { key: "Content-Security-Policy", value: csp },
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
  { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(self)" },
  ...(isDev ? [] : [{ key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" }]),
];

const nextConfig: NextConfig = {
  devIndicators: { position: "bottom-right" }, // bottom-left covers "Log out" in the admin menu
  cacheComponents: !cloudflareBuild,
  partialPrefetching: !cloudflareBuild,
  poweredByHeader: false,
  serverExternalPackages: ["embedded-postgres", "pg"],
  // pg loads its Workers socket (pg-cloudflare) with a runtime require that tracing misses.
  ...(cloudflareBuild ? { outputFileTracingIncludes: { "/**": ["./node_modules/pg-cloudflare/**"] } } : {}),
  experimental: {
    serverActions: { bodySizeLimit: "2mb" },
  },
  images: {
    formats: ["image/avif", "image/webp"],
    deviceSizes: [360, 640, 828, 1080, 1280, 1920],
    // Public uploads on AWS are served from S3 (or CloudFront in front of it);
    // without these patterns next/image rejects listing photos on that runtime.
    remotePatterns: [
      { protocol: "https", hostname: "*.s3.*.amazonaws.com", pathname: "/uploads/**" },
      { protocol: "https", hostname: "*.cloudfront.net", pathname: "/uploads/**" },
    ],
  },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
  async redirects() {
    return [
      { source: "/shop", destination: "/search", permanent: false },
      { source: "/marketplace", destination: "/search", permanent: false },
      { source: "/offers", destination: "/bargain", permanent: false },
    ];
  },
};

export default nextConfig;
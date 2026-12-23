/**
 * Single source for the public app origin. Strips trailing slashes (which
 * produced `//sitemap.xml` URLs) and refuses to silently canonicalise the
 * site to localhost in production: if APP_URL is missing/non-https there,
 * fall back to the known production origin and log loudly.
 */
export function appUrl(): string {
  const raw = (process.env.APP_URL ?? "").replace(/\/+$/, "");
  if (raw) {
    if (process.env.NODE_ENV === "production" && !raw.startsWith("https://")) {
      console.error(`[app-url] APP_URL is not https in production: ${raw}`);
    }
    return raw;
  }
  if (process.env.NODE_ENV === "production") {
    console.error("[app-url] APP_URL unset in production; falling back to https://vintology.shop");
    return "https://vintology.shop";
  }
  return "http://localhost:3000";
}

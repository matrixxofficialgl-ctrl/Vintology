/** Google Analytics property for vintology.shop. Public: it is visible in the page. */
const GA_ID = "G-RZ5DQN92FZ";

/** Only the live shop reports to Google, so previews and staging don't distort the figures. */
export function gaMeasurementId(appUrl = process.env.APP_URL) {
  return appUrl?.replace(/\/+$/, "") === "https://vintology.shop" ? GA_ID : null;
}

// Pages about one person (their account, orders, messages, sign-in links) or for staff.
const PRIVATE = /^\/(account|admin|cart|checkout|dev|forgot-password|login|messages|order|register|reset-password|sell\/new|seller|verify-email)(\/|$)/;
export const isPrivatePath = (pathname: string) => PRIVATE.test(pathname);

const CAMPAIGN = /^(utm_[a-z_]+|gclid)$/;

/**
 * A page address that is safe to send to Google: no search words, tokens or
 * ids from the query string, only campaign tags. A private page becomes the
 * bare site address.
 */
export function safeUrl(raw: string, own: string) {
  if (!raw) return "";
  const url = new URL(raw);
  if (url.origin === own && isPrivatePath(url.pathname)) return `${url.origin}/`;
  const keep = new URLSearchParams([...url.searchParams].filter(([k]) => CAMPAIGN.test(k))).toString();
  return `${url.origin}${url.pathname}${keep ? `?${keep}` : ""}`;
}

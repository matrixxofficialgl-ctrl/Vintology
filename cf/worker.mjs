// Cloudflare Worker entry (wrangler.jsonc "main").
// Wraps the OpenNext worker and provides Prisma's query-compiler WebAssembly as a
// natively imported module, so the Next.js bundle never has to load .wasm itself.
// Both imports are produced by `npm run cf:build`.
import queryCompiler from "../.open-next/vt/query_compiler_fast_bg.wasm";
import handler from "../.open-next/worker.js";
import { connectChat } from "./chat-room.mjs";

globalThis.__VT_PRISMA_QC_WASM = queryCompiler;

// ---------------------------------------------------------------- Content Security Policy
// Scripts must come from this origin or carry this request's nonce: no
// 'unsafe-inline', so injected inline scripts can't run. Next.js reads the nonce
// from the request's CSP header and puts it on every script it renders.
// Pages must render per request for this (no prerendered HTML: see not-found.tsx).
const FORM_TARGETS = "https://getsafepay.com https://sandbox.api.getsafepay.com https://checkout.stripe.com"; // hosted checkout redirects

// Google sign-in (Firebase Auth popup): only when FIREBASE_AUTH_DOMAIN is set.
// The popup helper loads Google's gapi script, frames the Firebase auth
// domain and calls the Firebase Auth APIs. Allowed site-wide because client-side
// navigation keeps the CSP of the first page a visitor loaded.
function googleSignInSources(env) {
  const domain = String(env.FIREBASE_AUTH_DOMAIN ?? "").trim();
  if (!/^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(domain)) return null;
  return {
    script: " https://apis.google.com",
    connect: " https://identitytoolkit.googleapis.com https://securetoken.googleapis.com",
    frame: ` https://${domain}`,
  };
}

// Google Analytics (src/components/layout/analytics.tsx), loaded only after a visitor
// agrees. Scripts are limited to the one gtag.js path. Mirrors next.config.ts.
const GA = {
  script: " https://www.googletagmanager.com/gtag/js",
  send: " https://www.googletagmanager.com https://*.google-analytics.com",
};

function contentSecurityPolicy(nonce, google, turnstile) {
  const ts = turnstile ? " https://challenges.cloudflare.com" : "";
  const frameSources = `${google?.frame ?? ""}${ts}`;
  return [
    "default-src 'self'",
    // static.cloudflareinsights.com: Web Analytics beacon (root layout).
    `script-src 'self' 'nonce-${nonce}'${google?.script ?? ""}${ts} https://static.cloudflareinsights.com${GA.script}`,
    "style-src 'self' 'unsafe-inline'", // React style attributes
    `img-src 'self' data: blob:${ts}${GA.send}`,
    "font-src 'self' data:",
    `connect-src 'self'${google?.connect ?? ""}${ts} https://cloudflareinsights.com${GA.send}`,
    "manifest-src 'self'",
    "worker-src 'self' blob:",
    frameSources ? `frame-src${frameSources}` : "frame-src 'none'",
    "frame-ancestors 'none'",
    "object-src 'none'",
    "base-uri 'self'",
    `form-action 'self' ${FORM_TARGETS}`,
    "upgrade-insecure-requests",
    "report-uri /api/csp-report",
    "report-to csp",
  ].join("; ");
}

function newNonce() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return btoa(String.fromCharCode(...bytes));
}

// ---------------------------------------------------------------- staging gate
// On the staging Worker only (VT_ENV=staging): never indexed, and when the
// STAGING_ACCESS_TOKEN secret is set, every request needs HTTP Basic auth with
// that token as the password (any user name). Payment webhooks stay reachable
// so gateway sandboxes can deliver; they carry their own signatures.
function timingSafeEqual(a, b) {
  const x = new TextEncoder().encode(a);
  const y = new TextEncoder().encode(b);
  let diff = x.length ^ y.length;
  for (let i = 0; i < Math.max(x.length, y.length); i++) diff |= (x[i] ?? 0) ^ (y[i] ?? 0);
  return diff === 0;
}

function stagingDenied(request, env) {
  const token = env.STAGING_ACCESS_TOKEN;
  if (!token) return null;
  if (new URL(request.url).pathname.startsWith("/api/payments/webhook/")) return null;
  const auth = request.headers.get("authorization") ?? "";
  if (auth.startsWith("Basic ")) {
    try {
      const decoded = atob(auth.slice(6));
      const password = decoded.slice(decoded.indexOf(":") + 1);
      if (timingSafeEqual(password, token)) return null;
    } catch {
      // fall through
    }
  }
  return new Response("Vintology staging: sign in with the staging access token.", {
    status: 401,
    headers: { "www-authenticate": 'Basic realm="Vintology staging", charset="UTF-8"', "x-robots-tag": "noindex, nofollow", "cache-control": "no-store" },
  });
}

const worker = {
  async fetch(request, env, ctx) {
    // One canonical address: www and plain http permanently redirect to https on the apex, path/query kept.
    const url = new URL(request.url);
    if (url.hostname === "www.vintology.shop" || (url.hostname === "vintology.shop" && url.protocol === "http:")) {
      url.hostname = "vintology.shop";
      url.protocol = "https:";
      return Response.redirect(url.toString(), 301);
    }
    const staging = env.VT_ENV === "staging";
    if (staging) {
      const denied = stagingDenied(request, env);
      if (denied) return denied;
    }

    if (url.pathname === "/ws/chat") return connectChat(request, url, env);

    // Emergency switch (wrangler var VT_CSP_NONCE=off): serve Next.js's own CSP from next.config.ts.
    if (env.VT_CSP_NONCE === "off") {
      const plain = await handler.fetch(request, env, ctx);
      if (!staging) return plain;
      const marked = new Response(plain.body, plain);
      marked.headers.set("x-robots-tag", "noindex, nofollow");
      return marked;
    }

    const nonce = newNonce();
    const policy = contentSecurityPolicy(nonce, googleSignInSources(env), Boolean(env.NEXT_PUBLIC_TURNSTILE_SITE_KEY));
    const headers = new Headers(request.headers);
    headers.set("content-security-policy", policy); // overwrites anything the client sent
    headers.delete("content-security-policy-report-only");
    const response = await handler.fetch(new Request(request, { headers }), env, ctx);

    const isHtml = (response.headers.get("content-type") ?? "").includes("text/html");
    if (!isHtml && !staging) return response;
    const out = new Response(response.body, response);
    if (isHtml) {
      out.headers.set("content-security-policy", policy);
      out.headers.set("reporting-endpoints", 'csp="/api/csp-report"');
    }
    if (staging) out.headers.set("x-robots-tag", "noindex, nofollow");
    return out;
  },

  // Cron trigger (wrangler.jsonc "triggers"): runs the maintenance route
  // in-process (email outbox, payments, offer expiry, order auto-completion).
  // The route only accepts a single-use token that exists in this isolate's
  // memory for the duration of the call, so it cannot be triggered from outside.
  async scheduled(_controller, env, ctx) {
    const { response, body } = await internal("/api/internal/cron", {}, null, env, ctx);
    if (!response.ok) console.error(`[cron] ${response.status} ${body.slice(0, 500)}`);
    else console.log(`[cron] ${body}`);
  },

  // Email Routing delivers support@vintology.shop here once its rule points to this
  // Worker (docs/EMAIL-SUPPORT.md). The email is stored, then a copy goes to the
  // address in the SUPPORT_FORWARD_TO secret, if set. Answering happens in the cron job.
  async email(message, env, ctx) {
    if (message.to.toLowerCase() !== "support@vintology.shop") {
      message.setReject("Unknown address");
      return;
    }
    const { bytes, truncated } = await readUpTo(message.raw, 512 * 1024);
    let stored = false;
    try {
      const headers = { "x-envelope-from": encodeURIComponent(message.from), "x-envelope-to": encodeURIComponent(message.to), "x-truncated": truncated ? "1" : "0", "content-type": "message/rfc822" };
      const { response, body } = await internal("/api/internal/email", headers, bytes, env, ctx);
      stored = response.ok && JSON.parse(body).stored === true;
      if (!stored) console.error(`[email] not stored: ${response.status} ${body.slice(0, 200)}`);
    } catch (e) {
      console.error("[email] not stored", e instanceof Error ? e.message : e);
    }
    let copied = false;
    if (env.SUPPORT_FORWARD_TO) {
      try {
        await message.forward(env.SUPPORT_FORWARD_TO);
        copied = true;
      } catch (e) {
        console.error("[email] copy not forwarded", e instanceof Error ? e.message : e);
      }
    }
    // Nobody has it: fail, so the sender's server tries again later.
    if (!stored && !copied) throw new Error("Temporarily unable to accept this email");
  },
};

/** Calls an internal route in-process with a token that only exists during the call. */
async function internal(path, headers, body, env, ctx) {
  const tokens = (globalThis.__VT_CRON_TOKENS ??= new Set());
  const token = `${crypto.randomUUID()}${crypto.randomUUID()}`;
  tokens.add(token);
  try {
    const response = await handler.fetch(new Request(`${env.APP_URL}${path}`, { method: "POST", headers: { ...headers, authorization: `Bearer ${token}` }, body }), env, ctx);
    return { response, body: await response.text() };
  } finally {
    tokens.delete(token);
  }
}

/** The first `max` bytes: text comes first in an email, large attachments last. */
async function readUpTo(stream, max) {
  const chunks = [];
  let size = 0;
  let truncated = false;
  for await (const chunk of stream.values({ preventCancel: true })) {
    const room = max - size;
    if (chunk.byteLength > room) truncated = true;
    if (room > 0) chunks.push(chunk.subarray(0, room));
    size += Math.min(chunk.byteLength, Math.max(room, 0));
    if (truncated) break;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.byteLength;
  }
  return { bytes, truncated };
}

export default worker;
export { BucketCachePurge, DOQueueHandler, DOShardedTagCache } from "../.open-next/worker.js";
export { ChatRoom } from "./chat-room.mjs";

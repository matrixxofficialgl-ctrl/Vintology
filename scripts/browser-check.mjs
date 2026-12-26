/**
 * Real-browser release check (no dependencies): drives headless Chrome over the
 * DevTools protocol and, for each page, reports
 *   - CSP violations and console errors / uncaught exceptions
 *   - whether React hydrated (i.e. the page's scripts actually ran under the CSP)
 *   - accessibility basics on the rendered DOM: lang, one h1, heading order,
 *     image alt text, accessible names for links/buttons/form fields, duplicate ids
 *
 *   node scripts/browser-check.mjs https://vintology.shop [/path ...]
 *     --cookie vt_session=<token>     sign in as a test user (never a real customer)
 *     --basic <token>                 staging access token (HTTP Basic password)
 *     --chrome <path>                 Chrome/Edge executable (auto-detected on Windows)
 *     --viewports [w,w,...]           responsive pass (docs/RESPONSIVE.md): check every page at
 *                                     each width (default 320,375,768,1280,1920,2560) for
 *                                     horizontal overflow and, below 1024px, small touch targets
 *
 * Exit code 1 if any page has a CSP violation, an uncaught error, failed to
 * hydrate, has an accessibility error, or (with --viewports) overflows horizontally
 * or has controls smaller than the WCAG 2.2 AA 24px minimum. Warnings don't fail the run.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const DEFAULT_PATHS = ["/", "/search", "/categories", "/stores", "/deals", "/bargain", "/services", "/classifieds", "/sell", "/about", "/trust", "/help", "/login", "/register", "/forgot-password", "/cart", "/this-page-does-not-exist"];

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i === -1) return undefined;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const cookie = flag("--cookie");
const basic = flag("--basic");
const chromeArg = flag("--chrome");
const DEFAULT_VIEWPORTS = [320, 375, 768, 1280, 1920, 2560];
let viewports = [null];
{
  const i = args.indexOf("--viewports");
  if (i !== -1) {
    const next = args[i + 1];
    const custom = next && /^\d+(,\d+)*$/.test(next);
    viewports = custom ? next.split(",").map(Number) : DEFAULT_VIEWPORTS;
    args.splice(i, custom ? 2 : 1);
  }
}
const [base, ...paths] = args;
if (!base) {
  console.error("Usage: node scripts/browser-check.mjs <base-url> [/path ...] [--cookie name=value] [--basic token]");
  process.exit(2);
}
const origin = new URL(base).origin;
const targets = (paths.length ? paths : DEFAULT_PATHS).map((p) => new URL(p, origin).toString());

const chrome =
  chromeArg ??
  ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
if (!chrome) {
  console.error("No Chrome/Edge found; pass --chrome <path>.");
  process.exit(2);
}

const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "vt-browser-check-"));
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", "--window-size=1280,900", "about:blank"], { stdio: "ignore" });

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function pageSocketUrl() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) return page.webSocketDebuggerUrl;
    } catch {
      // not up yet
    }
    await sleep(200);
  }
  throw new Error("Chrome did not start");
}

function cdp(url) {
  const ws = new WebSocket(url);
  let id = 0;
  const pending = new Map();
  const listeners = new Set();
  ws.addEventListener("message", (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    } else for (const l of listeners) l(msg);
  });
  return {
    ready: new Promise((r, j) => {
      ws.addEventListener("open", r);
      ws.addEventListener("error", j);
    }),
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      }),
    on: (fn) => listeners.add(fn),
    close: () => ws.close(),
  };
}

// Runs inside the page. Keep it self-contained.
const AUDIT = `(() => {
  const errors = [], warnings = [];
  const name = (el) => {
    const label = el.getAttribute("aria-label") || el.getAttribute("title") || "";
    const by = (el.getAttribute("aria-labelledby") || "").split(/\\s+/).filter(Boolean).map((id) => document.getElementById(id)?.textContent || "").join(" ");
    const imgs = [...el.querySelectorAll("img[alt], svg[aria-label]")].map((i) => i.getAttribute("alt") || i.getAttribute("aria-label")).join(" ");
    return (label + " " + by + " " + (el.innerText || el.textContent || "") + " " + imgs).trim();
  };
  const visible = (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length) && getComputedStyle(el).visibility !== "hidden";
  const desc = (el) => el.outerHTML.slice(0, 140).replace(/\\s+/g, " ");

  if (!document.documentElement.lang) errors.push("<html> has no lang attribute");
  if (!document.title.trim()) errors.push("page has no <title>");
  const h1s = [...document.querySelectorAll("h1")].filter(visible);
  if (h1s.length === 0) warnings.push("no visible <h1>");
  if (h1s.length > 1) warnings.push(h1s.length + " visible <h1> elements");
  let last = 0;
  for (const h of [...document.querySelectorAll("h1,h2,h3,h4,h5,h6")].filter(visible)) {
    const lvl = Number(h.tagName[1]);
    if (last && lvl > last + 1) { warnings.push("heading jumps h" + last + " → h" + lvl + ": " + h.textContent.trim().slice(0, 50)); }
    last = lvl;
  }
  for (const img of document.querySelectorAll("img")) if (!img.hasAttribute("alt")) errors.push("image without alt: " + desc(img));
  for (const el of document.querySelectorAll("a[href], button, [role=button]")) if (visible(el) && !name(el)) errors.push("control without an accessible name: " + desc(el));
  for (const el of document.querySelectorAll("input, select, textarea")) {
    const t = (el.getAttribute("type") || "").toLowerCase();
    if (["hidden", "submit", "button", "reset", "image"].includes(t) || !visible(el)) continue;
    const labelled = el.getAttribute("aria-label") || el.getAttribute("aria-labelledby") || el.getAttribute("title") || el.closest("label") || (el.id && document.querySelector('label[for="' + CSS.escape(el.id) + '"]'));
    if (!labelled) errors.push("form field without a label: " + desc(el));
  }
  const seen = new Map();
  for (const el of document.querySelectorAll("[id]")) seen.set(el.id, (seen.get(el.id) || 0) + 1);
  for (const [id, n] of seen) if (n > 1) errors.push("duplicate id '" + id + "' (" + n + "×)");
  const hydrated = [document.documentElement, document.body, ...document.querySelectorAll("body *")].slice(0, 400).some((el) => Object.keys(el).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactProps") || k.startsWith("__reactContainer")));
  const bare = [...document.querySelectorAll("script:not([src])")].filter((s) => !s.nonce && (!s.type || s.type === "text/javascript" || s.type === "module"));
  return { errors, warnings, hydrated, unnonced: bare.length, bareScripts: bare.map((s) => s.outerHTML.slice(0, 160)), title: document.title };
})()`;

// Runs inside the page: responsive layout problems at the current viewport.
const LAYOUT = `(() => {
  const errors = [], warnings = [];
  const vw = document.documentElement.clientWidth;
  const desc = (el) => el.outerHTML.slice(0, 120).replace(/\\s+/g, " ");
  const visible = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== "hidden" && cs.display !== "none"; };
  // inside a deliberate horizontal scroller (carousel, table wrapper) or a clipped/hidden box?
  const contained = (el) => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === "auto" || o === "scroll" || o === "hidden" || o === "clip") return true; } return false; };
  if (document.documentElement.scrollWidth > vw + 1) {
    const culprits = [...document.querySelectorAll("body *")].filter((el) => visible(el) && el.getBoundingClientRect().right > vw + 1 && !contained(el));
    const top = culprits.filter((el) => !culprits.some((o) => o !== el && o.contains(el))).slice(0, 3);
    errors.push("horizontal overflow: page is " + document.documentElement.scrollWidth + "px wide in a " + vw + "px viewport" + (top.length ? "; widest: " + top.map(desc).join(" | ") : ""));
  }
  if (vw < 1024) {
    // WCAG 2.2 SC 2.5.8 (AA): a target is fine if it is at least 24x24, OR if a 24px-diameter
    // circle centred on it doesn't intersect another target or another undersized target's circle.
    const targets = [];
    for (const el of document.querySelectorAll("a[href], button, [role=button], input:not([type=hidden]), select, textarea, summary")) {
      if (!visible(el)) continue;
      // inline links inside running text are exempt
      if (el.tagName === "A" && getComputedStyle(el).display === "inline" && el.parentElement && /\\S/.test((el.parentElement.textContent || "").replace(el.textContent || "", ""))) continue;
      // a checkbox/radio wrapped by its label uses the label as the target
      const target = (el.type === "checkbox" || el.type === "radio") && el.closest("label") ? el.closest("label") : el;
      const r = target.getBoundingClientRect();
      if (r.width <= 1 && r.height <= 1) continue; // visually hidden (e.g. skip link until focused)
      if (r.bottom < 0 || r.right < 0) continue;
      targets.push({ el, r, cx: r.left + r.width / 2, cy: r.top + r.height / 2, under: r.width < 24 || r.height < 24 });
    }
    const distToRect = (x, y, r) => Math.hypot(Math.max(r.left - x, 0, x - r.right), Math.max(r.top - y, 0, y - r.bottom));
    const tiny = [], small = [];
    for (const t of targets) {
      if (t.under) {
        const crowded = targets.some((o) => o !== t && !o.el.contains(t.el) && !t.el.contains(o.el) && (distToRect(t.cx, t.cy, o.r) < 12 || (o.under && Math.hypot(t.cx - o.cx, t.cy - o.cy) < 24)));
        if (crowded) tiny.push(desc(t.el) + " (" + Math.round(t.r.width) + "×" + Math.round(t.r.height) + ")");
      } else if (t.r.width < 44 || t.r.height < 44) small.push(t);
    }
    for (const t of tiny.slice(0, 5)) errors.push("touch target under 24px with no spacing: " + t);
    if (tiny.length > 5) errors.push("…and " + (tiny.length - 5) + " more crowded targets under 24px");
    if (small.length) warnings.push(small.length + " touch target(s) between 24 and 44px: " + small.slice(0, 6).map(({ el, r }) => { return Math.round(r.width) + "×" + Math.round(r.height) + " " + (el.getAttribute("aria-label") || el.textContent.trim() || el.name || el.tagName).slice(0, 30); }).join(" | "));
  }
  return { errors, warnings };
})()`;

async function checkPage(page, url) {
  const events = [];
  let docCsp = null;
  const off = (msg) => {
    if (msg.method === "Log.entryAdded") {
      const e = msg.params.entry;
      if (e.level === "error" || e.source === "security" || /Content Security Policy/i.test(e.text)) events.push({ kind: /Content Security Policy/i.test(e.text) ? "csp" : "console", text: e.text });
    } else if (msg.method === "Runtime.exceptionThrown") {
      const d = msg.params.exceptionDetails;
      events.push({ kind: "exception", text: d.exception?.description?.split("\n")[0] ?? d.text });
    } else if (msg.method === "Network.responseReceived" && msg.params.type === "Document" && !docCsp) {
      const h = msg.params.response.headers;
      docCsp = h["content-security-policy"] ?? h["Content-Security-Policy"] ?? "";
      if (msg.params.response.status >= 400) events.push({ kind: "http", text: `${msg.params.response.status} ${msg.params.response.url.replace(origin, "")}` });
    } else if (msg.method === "Network.responseReceived" && msg.params.response.status >= 400) {
      events.push({ kind: "http", text: `${msg.params.response.status} ${msg.params.response.url.replace(origin, "")}` });
    } else if (msg.method === "Runtime.consoleAPICalled" && msg.params.type === "error") {
      const text = msg.params.args.map((a) => a.value ?? a.description ?? "").join(" ");
      events.push({ kind: /Content Security Policy/i.test(text) ? "csp" : "console", text });
    }
  };
  page.on(off);
  let loaded = false;
  const onLoad = (msg) => {
    if (msg.method === "Page.loadEventFired") loaded = true;
  };
  page.on(onLoad);
  const nav = await page.send("Page.navigate", { url });
  const status = nav.errorText ? nav.errorText : "ok";
  for (let i = 0; i < 100 && !loaded; i++) await sleep(100);
  // wait for hydration (React attaches fibers to the document), then for late errors
  const HYDRATED = `Object.keys(document.documentElement).some((k) => k.startsWith("__reactFiber") || k.startsWith("__reactContainer")) || Object.keys(document.body).some((k) => k.startsWith("__reactFiber"))`;
  for (let i = 0; i < 40; i++) {
    const h = await page.send("Runtime.evaluate", { expression: HYDRATED, returnByValue: true });
    if (h.result?.value) break;
    await sleep(200);
  }
  await sleep(800);
  // A redirect or late stream can swap the document mid-check: wait for React's hidden streaming
  // containers to go, and ask again if an evaluation came back empty.
  const evaluate = async (expression) => {
    for (let i = 0; i < 5; i++) {
      const value = (await page.send("Runtime.evaluate", { expression, returnByValue: true })).result?.value;
      if (value !== undefined) return value;
      await sleep(500);
    }
    return { hydrated: false, errors: ["page could not be inspected"], warnings: [], unnonced: 0, bareScripts: [] };
  };
  for (let i = 0; i < 25 && (await evaluate(`!!document.querySelector('div[hidden][id^="S:"]')`)) === true; i++) await sleep(200);
  const audit = await evaluate(AUDIT);
  if (currentViewport) {
    const layout = await evaluate(LAYOUT);
    audit.errors.push(...layout.errors.map((e) => "layout: " + e));
    audit.warnings.push(...layout.warnings.map((w) => "layout: " + w));
  }
  const nonceCsp = /'nonce-/.test(docCsp ?? "");
  return { url, status, events, ...audit, unnonced: nonceCsp ? audit.unnonced : 0, bareScripts: nonceCsp ? audit.bareScripts : [] };
}

let failed = false;
let currentViewport = null;
try {
  const page = cdp(await pageSocketUrl());
  await page.ready;
  await Promise.all([page.send("Page.enable"), page.send("Runtime.enable"), page.send("Log.enable"), page.send("Network.enable")]);
  if (basic) await page.send("Network.setExtraHTTPHeaders", { headers: { authorization: `Basic ${Buffer.from(`check:${basic}`).toString("base64")}` } });
  if (cookie) {
    const [n, ...v] = cookie.split("=");
    await page.send("Network.setCookie", { name: n, value: v.join("="), url: origin, httpOnly: true, secure: origin.startsWith("https") });
  }
  for (const vp of viewports) {
  currentViewport = vp;
  if (vp) {
    const mobile = vp < 768;
    await page.send("Emulation.setDeviceMetricsOverride", { width: vp, height: mobile ? 800 : vp <= 1024 ? 1024 : 1000, deviceScaleFactor: mobile ? 2 : 1, mobile });
    await page.send("Emulation.setTouchEmulationEnabled", mobile ? { enabled: true, maxTouchPoints: 5 } : { enabled: false });
    console.log(`== viewport ${vp}px${mobile ? " (mobile, touch)" : ""}`);
  }
  for (const url of targets) {
    let r = await checkPage(page, url);
    // Workers Free plan CPU limit: retry a 503 a few times before reporting it
    for (let i = 0; i < 3 && r.events.some((e) => e.kind === "http" && e.text.startsWith("503 ") && new URL(url).pathname === e.text.slice(4)); i++) {
      console.log(`  (503 on ${new URL(url).pathname}, retrying)`);
      await sleep(1500);
      r = await checkPage(page, url);
    }
    const path = new URL(url).pathname;
    const csp = r.events.filter((e) => e.kind === "csp");
    const errs = r.events.filter((e) => e.kind !== "csp" && !/Failed to load resource/.test(e.text) && !(e.kind === "http" && e.text.startsWith("404 ")));
    for (const b of r.bareScripts ?? []) console.log(`    inline script without nonce: ${b}`);
    const bad = r.status !== "ok" || csp.length > 0 || errs.some((e) => e.kind === "exception") || !r.hydrated || r.errors.length > 0 || r.unnonced > 0;
    if (bad) failed = true;
    console.log(`${bad ? "✗" : "✓"} ${path}  ${r.hydrated ? "hydrated" : "NOT HYDRATED"}${r.unnonced ? `, ${r.unnonced} inline script(s) without nonce` : ""}`);
    for (const e of csp) console.log(`    CSP: ${e.text.slice(0, 300)}`);
    for (const e of errs) console.log(`    ${e.kind}: ${e.text.slice(0, 300)}`);
    for (const e of r.errors) console.log(`    a11y error: ${e}`);
    for (const w of r.warnings) console.log(`    a11y warning: ${w}`);
  }
  }
  page.close();
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  proc.kill();
  await sleep(500);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Chrome may still hold files briefly
  }
}
process.exit(failed ? 1 : 0);

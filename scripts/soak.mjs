/**
 * Extended-browsing soak test (AUD-04 regression, no dependencies).
 *
 * Drives headless Chrome over the DevTools protocol like a shopper: starts on a
 * page, scrolls it to the bottom (so visible <Link>s prefetch, as they do for real
 * visitors), then clicks a random same-site link (a client-side navigation, i.e.
 * an RSC request) and repeats. Every response is recorded; any 5xx, any Cloudflare
 * "Error 1102" (Worker exceeded resource limits) page and any page that fails to
 * render a <main> counts as a failure.
 *
 *   node scripts/soak.mjs https://vintology.shop [--steps 60] [--seed 1] [--width 375]
 *     --cookie vt_session=<token>   browse signed in (test accounts only)
 *     --basic <token>               staging access token
 *
 * Exit code 1 if anything failed. Read-only: it never submits forms, never follows
 * logout/cart/checkout/admin links and never changes data.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const flag = (name, dflt) => {
  const i = args.indexOf(name);
  if (i === -1) return dflt;
  const v = args[i + 1];
  args.splice(i, 2);
  return v;
};
const steps = Number(flag("--steps", "60"));
let seed = Number(flag("--seed", "1"));
const width = Number(flag("--width", "1280"));
const cookie = flag("--cookie");
const basic = flag("--basic");
const base = args[0];
if (!base) {
  console.error("Usage: node scripts/soak.mjs <base-url> [--steps n] [--seed n] [--width px] [--cookie name=value] [--basic token]");
  process.exit(2);
}
const origin = new URL(base).origin;
const SKIP = /^\/(logout|api|admin|seller|checkout|cart|pay|order|account|messages|offers|login|register|forgot-password|reset-password)(\/|$)/;

const rand = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const chrome = ["C:/Program Files/Google/Chrome/Application/chrome.exe", "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "/usr/bin/google-chrome", "/usr/bin/chromium", "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"].find((p) => existsSync(p));
if (!chrome) {
  console.error("No Chrome/Edge found.");
  process.exit(2);
}
const port = 9300 + Math.floor(Math.random() * 500);
const profile = mkdtempSync(join(tmpdir(), "vt-soak-"));
const proc = spawn(chrome, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--no-first-run", "--no-default-browser-check", "--disable-extensions", `--window-size=${width},900`, "about:blank"], { stdio: "ignore" });

async function pageSocketUrl() {
  for (let i = 0; i < 50; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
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
    ready: new Promise((r, j) => (ws.addEventListener("open", r), ws.addEventListener("error", j))),
    send: (method, params = {}) => new Promise((resolve, reject) => (pending.set(++id, { resolve, reject }), ws.send(JSON.stringify({ id, method, params })))),
    on: (fn) => listeners.add(fn),
    close: () => ws.close(),
  };
}

const failures = [];
const stats = { requests: 0, rsc: 0, documents: 0, byStatus: {} };
const reqUrl = new Map();

try {
  const page = cdp(await pageSocketUrl());
  await page.ready;
  await page.send("Network.enable");
  await page.send("Page.enable");
  await page.send("Runtime.enable");
  if (width < 768) await page.send("Emulation.setDeviceMetricsOverride", { width, height: 800, deviceScaleFactor: 2, mobile: true });
  const headers = {};
  if (basic) headers.authorization = `Basic ${Buffer.from(`staging:${basic}`).toString("base64")}`;
  if (Object.keys(headers).length) await page.send("Network.setExtraHTTPHeaders", { headers });
  if (cookie) {
    const [name, ...v] = cookie.split("=");
    await page.send("Network.setCookie", { name, value: v.join("="), url: origin, secure: origin.startsWith("https"), httpOnly: true });
  }

  page.on((m) => {
    if (m.method === "Network.requestWillBeSent") reqUrl.set(m.params.requestId, m.params.request.url);
    if (m.method !== "Network.responseReceived") return;
    const { response, type } = m.params;
    if (!response.url.startsWith(origin)) return;
    stats.requests++;
    stats.byStatus[response.status] = (stats.byStatus[response.status] ?? 0) + 1;
    if (type === "Document") stats.documents++;
    if (/[?&]_rsc=/.test(response.url) || response.headers?.["content-type"]?.includes("text/x-component")) stats.rsc++;
    if (response.status >= 500) failures.push({ kind: `HTTP ${response.status}`, url: response.url.replace(origin, "") });
  });

  const evalJs = async (expression) => (await page.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true })).result.value;

  await page.send("Page.navigate", { url: new URL(base).toString() });
  await sleep(3500);
  const started = Date.now();
  for (let step = 1; step <= steps; step++) {
    // Scroll through the page like a reader so in-viewport links prefetch.
    await evalJs(`(async () => { const h = document.documentElement.scrollHeight; for (let y = 0; y < h; y += innerHeight * 0.8) { scrollTo(0, y); await new Promise(r => setTimeout(r, 120)); } })()`);
    await sleep(600);
    const state = await evalJs(`({ path: location.pathname + location.search, has1102: /Error 1102|Worker exceeded resource limits/i.test(document.body?.innerText ?? ""), main: !!document.querySelector("main"), links: [...document.querySelectorAll('a[href^="/"]')].map(a => a.getAttribute("href")).filter(h => !h.startsWith("//")) })`);
    if (state.has1102) failures.push({ kind: "Error 1102 page", url: state.path });
    else if (!state.main) failures.push({ kind: "no <main> rendered", url: state.path });
    const links = [...new Set(state.links)].filter((h) => !SKIP.test(new URL(h, origin).pathname));
    const next = links.length ? links[Math.floor(rand() * links.length)] : "/";
    process.stdout.write(`${String(step).padStart(3)} ${state.path} -> ${next}\n`);
    // Click the real anchor so Next.js does a client-side (RSC) navigation, as a shopper would.
    const clicked = await evalJs(`(() => { const a = [...document.querySelectorAll('a[href]')].find(a => a.getAttribute("href") === ${JSON.stringify(next)}); if (!a) return false; a.scrollIntoView({ block: "center" }); a.click(); return true; })()`);
    if (!clicked) await page.send("Page.navigate", { url: new URL(next, origin).toString() });
    await sleep(1800);
  }
  const mins = ((Date.now() - started) / 60000).toFixed(1);
  console.log(`\n${steps} navigations in ${mins} min — ${stats.requests} same-origin responses (${stats.documents} documents, ${stats.rsc} RSC), by status ${JSON.stringify(stats.byStatus)}`);
  page.close();
} finally {
  proc.kill();
  await sleep(300);
  try {
    rmSync(profile, { recursive: true, force: true });
  } catch {
    // Chrome may still hold files on Windows
  }
}

if (failures.length) {
  console.log(`\n✗ ${failures.length} failure(s):`);
  for (const f of failures) console.log(`  ${f.kind}  ${f.url}`);
  process.exit(1);
}
console.log("✓ no 5xx, no Error 1102, every page rendered");

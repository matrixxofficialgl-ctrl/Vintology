"use client";

import { usePathname } from "next/navigation";
import { Suspense, useEffect, useRef, useSyncExternalStore } from "react";
import Link from "@/components/ui/link";
import { buttonClass } from "@/components/ui/primitives";
import { isPrivatePath, safeUrl } from "@/domain/analytics";

type Choice = "yes" | "no" | "unasked";
type GaWindow = Window & { dataLayer?: unknown[] } & Record<`ga-disable-${string}`, boolean>;
const KEY = "vt_analytics";
const CHANGED = "vt-analytics-choice";

function readChoice(): Choice {
  // A browser-wide "don't track me" signal counts as no, without asking.
  if ((navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl) return "no";
  try {
    const v = localStorage.getItem(KEY);
    return v === "yes" || v === "no" ? v : "unasked";
  } catch {
    return "no"; // storage blocked: we couldn't remember an answer, so don't ask or track
  }
}

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

/** null while rendering on the server, where the answer isn't known. */
const useChoice = () => useSyncExternalStore<Choice | null>(subscribe, readChoice, () => null);

function choose(choice: "yes" | "no") {
  try {
    localStorage.setItem(KEY, choice);
  } catch {}
  if (choice === "no") {
    const domains = ["", `; domain=.${location.hostname.replace(/^www\./, "")}`];
    for (const name of document.cookie.split("; ").map((c) => c.split("=")[0]).filter((n) => /^_ga(_|$)/.test(n)))
      for (const d of domains) document.cookie = `${name}=; path=/; max-age=0${d}`;
  }
  window.dispatchEvent(new Event(CHANGED));
}

// gtag.js only understands the `arguments` object, not an array.
// eslint-disable-next-line @typescript-eslint/no-unused-vars
function gtag(..._args: unknown[]) {
  // eslint-disable-next-line prefer-rest-params -- see above
  ((window as unknown as GaWindow).dataLayer ??= []).push(arguments);
}

let script: Promise<void> | null = null;

/** Loads gtag.js once. It stays switched off except inside `sendPageView`. */
function load(gaId: string) {
  return (script ??= new Promise((resolve, reject) => {
    (window as unknown as GaWindow)[`ga-disable-${gaId}`] = true;
    gtag("consent", "default", { analytics_storage: "granted", ad_storage: "denied", ad_user_data: "denied", ad_personalization: "denied" });
    gtag("js", new Date());
    gtag("config", gaId, { send_page_view: false, allow_google_signals: false, allow_ad_personalization_signals: false, cookie_expires: 395 * 86_400 });
    const s = document.createElement("script");
    s.async = true;
    s.src = `https://www.googletagmanager.com/gtag/js?id=${gaId}`;
    // The file sets itself up just after it loads and drops events until then. It has
    // no signal for this while switched off, so give it a moment.
    s.onload = () => setTimeout(resolve, 1500);
    s.onerror = () => {
      script = null; // offline or blocked: try again on the next page
      s.remove();
      reject(new Error("gtag.js did not load"));
    };
    document.head.append(s);
  }));
}

/**
 * Google's own automatic events copy the raw address, search words included, and
 * can't be turned off from here. So the documented off switch stays on, and is
 * lifted only while this one cleaned event is handed over.
 */
function sendPageView(gaId: string, page_referrer: string) {
  const w = window as unknown as GaWindow;
  w[`ga-disable-${gaId}`] = false;
  gtag("event", "page_view", { page_location: safeUrl(location.href, location.origin), page_referrer, page_title: document.title });
  w[`ga-disable-${gaId}`] = true;
}

/** Google Analytics, loaded only after the visitor agrees and never reporting private pages. */
export function Analytics({ gaId }: { gaId: string }) {
  return (
    <Suspense fallback={null}>
      <Tracker gaId={gaId} />
    </Suspense>
  );
}

function Tracker({ gaId }: { gaId: string }) {
  const pathname = usePathname();
  const choice = useChoice();
  const hidden = isPrivatePath(pathname);

  const previous = useRef<string | null>(null);

  useEffect(() => {
    if (choice !== "yes" || hidden) return;
    let left = false;
    // Wait for the new page's title, which can arrive just after the address changes.
    const t = setTimeout(async () => {
      try {
        await load(gaId);
      } catch {
        return;
      }
      if (left) return;
      sendPageView(gaId, previous.current ?? safeUrl(document.referrer, location.origin));
      previous.current = safeUrl(location.href, location.origin);
    }, 500);
    return () => {
      left = true;
      clearTimeout(t);
    };
  }, [gaId, choice, hidden, pathname]);

  if (choice !== "unasked" || hidden) return null;
  return (
    <section aria-label="Cookie choice" className="fixed inset-x-3 bottom-[calc(4.75rem+env(safe-area-inset-bottom))] z-50 rounded-2xl border border-line bg-card p-4 shadow-2xl sm:right-auto sm:w-[26rem] sm:p-5 lg:bottom-6 lg:left-6">
      <p className="text-[15px] leading-6 text-ink-2">
        May we use Google Analytics cookies to see which pages people use? Vintology works the same either way.{" "}
        <Link href="/cookie-policy" className="font-medium text-gold-ink underline underline-offset-2">Cookie Policy</Link>
      </p>
      <Buttons />
    </section>
  );
}

function Buttons() {
  return (
    <div className="mt-3 grid grid-cols-2 gap-2">
      <button type="button" onClick={() => choose("no")} className={buttonClass("outline", "md", "min-h-11")}>No thanks</button>
      <button type="button" onClick={() => choose("yes")} className={buttonClass("outline", "md", "min-h-11")}>Allow</button>
    </div>
  );
}

/** Lets a visitor see and change their answer on the Cookie Policy page. */
export function AnalyticsChoice() {
  const choice = useChoice();
  return (
    <section id="analytics-choice" className="container-vt max-w-3xl pb-12">
      <h2 className="mb-2 text-2xl font-semibold">Your analytics choice</h2>
      <p role="status" className="leading-7 text-ink-2">
        {choice === "yes" ? "You allow Google Analytics cookies in this browser." : choice === "unasked" ? "You haven't chosen yet, so Google Analytics is off." : "Google Analytics is off in this browser."}
      </p>
      <div className="max-w-sm">
        <Buttons />
      </div>
    </section>
  );
}

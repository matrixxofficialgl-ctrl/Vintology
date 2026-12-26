"use client";

import { useEffect, useRef } from "react";

/**
 * Cloudflare Turnstile widget.
 * Renders a challenge and returns a token the server must verify.
 *
 * Usage:
 *   <TurnstileWidget action="login" onSuccess={(token) => setToken(token)} />
 *   Then include <input type="hidden" name="cf-turnstile-response" value={token} />
 *   in the form, and call verifyTurnstile(token) in the server action.
 *
 * The sitekey comes from NEXT_PUBLIC_TURNSTILE_SITE_KEY (public, safe to expose,
 * inlined at build time). The secret key lives server-side only in
 * TURNSTILE_SECRET_KEY. In production a missing site key renders an error
 * instead of silently falling back to the always-pass test key.
 */

declare global {
  interface Window {
    turnstile?: {
      render: (container: string | HTMLElement, opts: object) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
  }
}

interface TurnstileWidgetProps {
  onSuccess: (token: string) => void;
  onError?: () => void;
  onExpire?: () => void;
  /** Named action reported to Turnstile (e.g. "login", "signup"). */
  action?: string;
  /** Cloudflare Turnstile site key — defaults to NEXT_PUBLIC_TURNSTILE_SITE_KEY */
  siteKey?: string;
}

const TEST_SITE_KEY = "1x00000000000000000000AA"; // always passes, local development only
const SCRIPT_SRC = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

let scriptPromise: Promise<void> | null = null;

function loadTurnstileScript(): Promise<void> {
  if (window.turnstile) return Promise.resolve();
  scriptPromise ??= new Promise<void>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_SRC;
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => {
      scriptPromise = null;
      reject(new Error("Turnstile script failed to load"));
    };
    document.head.appendChild(script);
  });
  return scriptPromise;
}

export function TurnstileWidget({ onSuccess, onError, onExpire, action, siteKey }: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const callbacksRef = useRef({ onSuccess, onError, onExpire });

  useEffect(() => {
    callbacksRef.current = { onSuccess, onError, onExpire };
  }, [onSuccess, onError, onExpire]);

  const key =
    siteKey?.trim() ||
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() ||
    (process.env.NODE_ENV === "production" ? "" : TEST_SITE_KEY);

  useEffect(() => {
    if (!key) return;
    let cancelled = false;
    let widgetId: string | null = null;

    loadTurnstileScript()
      .then(() => {
        if (cancelled || !containerRef.current || !window.turnstile) return;
        widgetId = window.turnstile.render(containerRef.current, {
          sitekey: key,
          action,
          // "flexible" never goes below 300px, which overflows a 320px phone
          size: containerRef.current.clientWidth < 300 ? "compact" : "flexible",
          theme: "auto",
          callback: (token: string) => callbacksRef.current.onSuccess(token),
          "error-callback": () => callbacksRef.current.onError?.(),
          "expired-callback": () => callbacksRef.current.onExpire?.(),
        });
      })
      .catch(() => callbacksRef.current.onError?.());

    return () => {
      cancelled = true;
      if (widgetId && window.turnstile) window.turnstile.remove(widgetId);
    };
  }, [key, action]);

  if (!key) {
    return (
      <p role="alert" className="rounded-xl bg-warning-wash p-3 text-[13px] text-warning">
        The security check is not configured yet. Please try again later or contact support.
      </p>
    );
  }

  return <div ref={containerRef} className="min-h-[65px]" />;
}

"use client";

import { useEffect, useRef } from "react";

/**
 * Cloudflare Turnstile widget (invisible or managed mode).
 * Renders a challenge and returns a token the server must verify.
 *
 * Usage:
 *   <TurnstileWidget onSuccess={(token) => setToken(token)} />
 *   Then include <input type="hidden" name="cf-turnstile-response" value={token} />
 *   in the form, and call verifyTurnstile(token) in the server action.
 *
 * The sitekey comes from NEXT_PUBLIC_TURNSTILE_SITE_KEY (public, safe to expose).
 * The secret key lives server-side only in TURNSTILE_SECRET_KEY.
 *
 * Phase 6D: Cloudflare Turnstile on registration, login, password reset, contact.
 */

declare global {
  interface Window {
    turnstile?: {
      render: (container: string | HTMLElement, opts: object) => string;
      reset: (widgetId: string) => void;
      remove: (widgetId: string) => void;
    };
    onloadTurnstileCallback?: () => void;
  }
}

interface TurnstileWidgetProps {
  onSuccess: (token: string) => void;
  onError?: () => void;
  onExpire?: () => void;
  /** "managed" (shows challenge when needed) or "invisible" (silent). Default: "managed" */
  appearance?: "managed" | "invisible";
  /** Cloudflare Turnstile site key — falls back to test key when not configured */
  siteKey?: string;
}

const TEST_SITE_KEY = "1x00000000000000000000AA"; // always passes, for dev/test

export function TurnstileWidget({
  onSuccess,
  onError,
  onExpire,
  appearance = "managed",
  siteKey,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetRef = useRef<string | null>(null);
  const key = siteKey ?? process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? TEST_SITE_KEY;

  useEffect(() => {
    const render = () => {
      if (!containerRef.current || !window.turnstile) return;
      widgetRef.current = window.turnstile.render(containerRef.current, {
        sitekey: key,
        appearance,
        callback: onSuccess,
        "error-callback": onError,
        "expired-callback": onExpire,
      });
    };

    if (window.turnstile) {
      render();
    } else {
      window.onloadTurnstileCallback = render;
      if (!document.getElementById("cf-turnstile-script")) {
        const script = document.createElement("script");
        script.id = "cf-turnstile-script";
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?onload=onloadTurnstileCallback";
        script.async = true;
        script.defer = true;
        document.head.appendChild(script);
      }
    }

    return () => {
      if (widgetRef.current && window.turnstile) {
        window.turnstile.remove(widgetRef.current);
        widgetRef.current = null;
      }
    };
  }, [key, appearance, onSuccess, onError, onExpire]);

  return <div ref={containerRef} className="mt-3" />;
}
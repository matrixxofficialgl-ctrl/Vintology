"use client";

import { useState } from "react";
import Link from "@/components/ui/link";
import { googleSignInAction } from "@/app/actions/auth";
import type { FirebaseWebConfig } from "@/server/auth/firebase";

type FirebaseAuthModule = typeof import("firebase/auth");
let authPromise: Promise<{ auth: import("firebase/auth").Auth; mod: FirebaseAuthModule }> | null = null;

/** Loads Firebase only when the button is pressed, and keeps nothing in browser storage. */
function firebaseAuth(config: FirebaseWebConfig) {
  authPromise ??= (async () => {
    const [{ initializeApp, getApps }, mod] = await Promise.all([import("firebase/app"), import("firebase/auth")]);
    const app = getApps().find((a) => a.name === "vt-google") ?? initializeApp(config, "vt-google");
    const auth = mod.initializeAuth(app, { persistence: mod.inMemoryPersistence, popupRedirectResolver: mod.browserPopupRedirectResolver });
    return { auth, mod };
  })();
  authPromise.catch(() => {
    authPromise = null;
  });
  return authPromise;
}

function popupMessage(code: string | undefined) {
  switch (code) {
    case "auth/popup-closed-by-user":
    case "auth/cancelled-popup-request":
    case "auth/user-cancelled":
      return null; // the visitor closed the window: nothing to report
    case "auth/popup-blocked":
      return "Your browser blocked the Google sign-in window. Allow pop-ups for vintology.shop and try again.";
    case "auth/network-request-failed":
      return "We couldn't reach Google. Check your connection and try again.";
    default:
      return "Google sign-in failed. Please try again.";
  }
}

function GoogleMark() {
  return (
    <svg aria-hidden="true" viewBox="0 0 48 48" className="h-5 w-5 shrink-0">
      <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
      <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
      <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
    </svg>
  );
}

export function GoogleSignIn({ config, next, label = "Continue with Google" }: { config: FirebaseWebConfig; next?: string; label?: string }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function onClick() {
    setPending(true);
    setError(null);
    try {
      const { auth, mod } = await firebaseAuth(config);
      const provider = new mod.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: "select_account" });
      let idToken: string;
      try {
        const result = await mod.signInWithPopup(auth, provider);
        idToken = await result.user.getIdToken();
      } catch (e) {
        setError(popupMessage((e as { code?: string })?.code));
        return;
      } finally {
        mod.signOut(auth).catch(() => {});
      }
      // On success the action redirects; it only returns when something went wrong.
      const res = await googleSignInAction(idToken, next);
      if (res && !res.ok) setError(res.error);
    } catch {
      setError("Google sign-in failed. Please try again.");
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      <button
        type="button"
        onClick={onClick}
        disabled={pending}
        aria-busy={pending}
        className="inline-flex h-12 w-full items-center justify-center gap-3 rounded-full border border-line bg-white px-5 text-[15px] font-medium text-ink shadow-sm transition hover:border-ink-4 hover:shadow-md disabled:pointer-events-none disabled:opacity-60"
      >
        <GoogleMark />
        {pending ? "Connecting to Google…" : label}
      </button>
      {error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {error}
        </p>
      )}
      <p className="mt-2 text-center text-xs text-ink-4">
        By continuing with Google you agree to our{" "}
        <Link href="/terms" className="underline underline-offset-2 hover:text-ink">Terms</Link> and{" "}
        <Link href="/privacy" className="underline underline-offset-2 hover:text-ink">Privacy Policy</Link>.
      </p>
      <div className="my-6 flex items-center gap-3 text-xs uppercase tracking-[0.14em] text-ink-4" aria-hidden="true">
        <span className="h-px flex-1 bg-line" />
        or
        <span className="h-px flex-1 bg-line" />
      </div>
    </div>
  );
}

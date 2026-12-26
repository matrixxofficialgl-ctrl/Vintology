"use client";

import Link from "@/components/ui/link";
import { useState } from "react";
import { Briefcase, Eye, EyeOff, ShoppingBag, Store, Wrench } from "lucide-react";
import { ActionForm, FieldError, SubmitButton, useFieldError, useFormResult } from "@/components/ui/action-form";
import { forgotPasswordAction, loginAction, resetPasswordAction, signupAction, verifyEmailAction } from "@/app/actions/auth";
import { TurnstileWidget } from "@/components/security/turnstile-widget";
import { cn } from "@/lib/utils";

const input = "h-12 w-full rounded-xl border border-line bg-white px-4 text-[15px] focus:border-gold focus:outline-none";

function Text({ name, label, type = "text", ...rest }: { name: string; label: string } & React.ComponentProps<"input">) {
  const error = useFieldError(name);
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">{label}</label>
      <input id={name} name={name} type={type} className={input} aria-invalid={!!error} aria-describedby={error ? `${name}-error` : undefined} {...rest} />
      <FieldError name={name} />
    </div>
  );
}

function PasswordField({ name = "password", label = "Password", autoComplete = "current-password", hint }: { name?: string; label?: string; autoComplete?: string; hint?: string }) {
  const [show, setShow] = useState(false);
  const error = useFieldError(name);
  const describedBy = [error ? `${name}-error` : null, hint ? `${name}-hint` : null].filter(Boolean).join(" ") || undefined;
  return (
    <div>
      <label htmlFor={name} className="mb-1.5 block text-sm font-medium">{label}</label>
      <div className="relative">
        <input id={name} name={name} type={show ? "text" : "password"} required autoComplete={autoComplete} className={cn(input, "pr-12")} aria-invalid={!!error} aria-describedby={describedBy} />
        <button type="button" onClick={() => setShow((s) => !s)} aria-label={show ? "Hide password" : "Show password"} className="absolute right-3 top-1/2 -translate-y-1/2 p-1 text-ink-4 hover:text-ink">
          {show ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
        </button>
      </div>
      {hint && <p id={`${name}-hint`} className="mt-1 text-[12px] text-ink-4">{hint}</p>}
      <FieldError name={name} />
    </div>
  );
}

/** Turnstile challenge plus the hidden field the server action verifies. */
function TurnstileField({ action }: { action: string }) {
  const [token, setToken] = useState("");
  const [resetKey, setResetKey] = useState(0);
  const result = useFormResult();
  const [seenResult, setSeenResult] = useState(result);
  // Turnstile tokens are single-use: after a failed submit the spent token
  // would fail again, so clear it and remount the widget for a fresh one.
  // (Adjusting state during render when the action result changes.)
  if (result !== seenResult) {
    setSeenResult(result);
    if (result && !result.ok) {
      setToken("");
      setResetKey((k) => k + 1);
    }
  }
  return (
    <div>
      <TurnstileWidget key={resetKey} action={action} onSuccess={setToken} onError={() => setToken("")} onExpire={() => setToken("")} />
      <input type="hidden" name="cf-turnstile-response" value={token} />
    </div>
  );
}

export function LoginForm({ next }: { next?: string }) {
  return (
    <ActionForm action={loginAction} successToast={false} className="space-y-4">
      {next && <input type="hidden" name="next" value={next} />}
      <Text name="email" label="Email" type="email" autoComplete="email" required />
      <PasswordField />
      <div className="flex items-center justify-between text-sm">
        <label className="flex items-center gap-2">
          <input type="checkbox" name="remember" className="h-4 w-4 accent-[var(--color-gold)]" /> Keep me signed in
        </label>
        <Link href="/forgot-password" className="text-gold-ink hover:underline">Forgot password?</Link>
      </div>
      <TurnstileField action="login" />
      <SubmitButton size="lg" className="w-full" pendingText="Signing in…">Sign in</SubmitButton>
    </ActionForm>
  );
}

const INTENTS = [
  { key: "shopper", icon: ShoppingBag, title: "Continue as Shopper", desc: "Buy, bargain and track orders." },
  { key: "seller", icon: Store, title: "Become a Seller", desc: "Sell your own new or pre-loved items." },
  { key: "vendor", icon: Briefcase, title: "Register as Business Vendor", desc: "Open a store with your catalogue." },
  { key: "service", icon: Wrench, title: "Become a Service Provider", desc: "Offer your skills and services." },
] as const;

export function RegisterForm({ initialIntent, next }: { initialIntent: string; next?: string }) {
  const [intent, setIntent] = useState<string>(INTENTS.some((i) => i.key === initialIntent) ? initialIntent : "shopper");
  const needsStore = intent === "vendor" || intent === "service";
  return (
    <ActionForm action={signupAction} successToast={false} className="space-y-5">
      {next && <input type="hidden" name="next" value={next} />}
      <fieldset>
        <legend className="mb-2 text-sm font-medium">How will you use Vintology?</legend>
        <div className="grid grid-cols-2 gap-2">
          {INTENTS.map(({ key, icon: Icon, title, desc }) => (
            <label key={key} className={cn("cursor-pointer rounded-2xl border p-3 transition focus-within:ring-2 focus-within:ring-gold focus-within:ring-offset-2", intent === key ? "border-ink bg-paper-2 ring-1 ring-ink" : "border-line hover:border-ink-4")}>
              <input type="radio" name="intent" value={key} checked={intent === key} onChange={() => setIntent(key)} className="sr-only" />
              <Icon className={cn("mb-1.5 h-5 w-5", intent === key ? "text-gold" : "text-ink-4")} strokeWidth={1.5} />
              <span className="block text-[13px] font-semibold leading-tight">{title}</span>
              <span className="block text-[11px] text-ink-4">{desc}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <Text name="name" label="Full name" autoComplete="name" required />
      <Text name="email" label="Email" type="email" autoComplete="email" required />
      {needsStore && <Text name="storeName" label={intent === "service" ? "Business name" : "Store name"} required />}
      {intent !== "shopper" && <Text name="phone" label="Phone (optional)" type="tel" autoComplete="tel" />}
      <PasswordField autoComplete="new-password" hint="At least 10 characters, with letters and a number or symbol." />
      <label className="tap flex items-start gap-2.5 text-[13px] text-ink-3">
        <input type="checkbox" name="acceptTerms" required className="mt-0.5 h-5 w-5 shrink-0 accent-[var(--color-gold)]" />
        <span>
          I agree to the <Link href="/terms" className="underline">Terms of Service</Link> and <Link href="/privacy" className="underline">Privacy Policy</Link>
          {intent !== "shopper" && <> and the <Link href="/seller-guidelines" className="underline">Seller Guidelines</Link></>}.
        </span>
      </label>
      <FieldError name="acceptTerms" />
      {needsStore && <p className="rounded-xl bg-info-wash p-3 text-[13px] text-info">Business and service accounts are reviewed before going live. You can prepare listings in the meantime.</p>}
      <TurnstileField action="signup" />
      <SubmitButton size="lg" className="w-full" pendingText="Creating account…">Create account</SubmitButton>
    </ActionForm>
  );
}

export function ForgotForm() {
  const [sent, setSent] = useState(false);
  if (sent) return <p className="rounded-2xl bg-success-wash p-4 text-sm text-success">If an account exists for that email, a reset link is on its way. It expires in 30 minutes.</p>;
  return (
    <ActionForm action={forgotPasswordAction} onSuccess={() => setSent(true)} successToast={false} className="space-y-4">
      <Text name="email" label="Email" type="email" autoComplete="email" required />
      <TurnstileField action="forgot-password" />
      <SubmitButton size="lg" className="w-full">Send reset link</SubmitButton>
    </ActionForm>
  );
}

export function ResetForm({ token }: { token: string }) {
  return (
    <ActionForm action={resetPasswordAction} successToast={false} className="space-y-4">
      <input type="hidden" name="token" value={token} />
      <PasswordField label="New password" autoComplete="new-password" hint="At least 10 characters, with letters and a number or symbol." />
      <PasswordField name="confirm" label="Confirm new password" autoComplete="new-password" />
      <FieldError name="token" />
      <SubmitButton size="lg" className="w-full">Set new password</SubmitButton>
    </ActionForm>
  );
}

export function VerifyForm({ token }: { token: string }) {
  const [done, setDone] = useState(false);
  if (done)
    return (
      <div className="space-y-4">
        <p className="rounded-2xl bg-success-wash p-4 text-sm text-success">Your email is verified.</p>
        <Link href="/account" className="font-semibold text-gold-ink underline">Go to your account</Link>
      </div>
    );
  return (
    <ActionForm action={verifyEmailAction} onSuccess={() => setDone(true)}>
      <input type="hidden" name="token" value={token} />
      <SubmitButton size="lg" className="w-full">Confirm my email</SubmitButton>
    </ActionForm>
  );
}

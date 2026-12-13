import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { connection } from "next/server";
import { ForgotForm } from "@/components/auth/forms";

export const metadata: Metadata = { title: "Reset your password", robots: { index: false } };

export default function ForgotPage() {
  return (
    <>
      <h1 className="text-4xl font-semibold">Forgot your password?</h1>
      <p className="mb-8 mt-2 text-ink-3">Enter your email and we&apos;ll send you a secure reset link.</p>
      <Suspense fallback={<div className="h-40" />}>
        <Form />
      </Suspense>
      <p className="mt-8 text-center text-sm"><Link href="/login" className="text-gold-ink hover:underline">Back to sign in</Link></p>
    </>
  );
}

// Rendered per request so the page carries the per-request CSP nonce (cf/worker.mjs).
async function Form() {
  await connection();
  return <ForgotForm />;
}

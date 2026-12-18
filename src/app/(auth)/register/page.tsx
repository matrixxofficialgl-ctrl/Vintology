import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { RegisterForm } from "@/components/auth/forms";
import { safeNext } from "@/lib/utils";
import { GoogleSignIn } from "@/components/auth/google-sign-in";
import { firebaseWebConfig } from "@/server/auth/firebase";

export const metadata: Metadata = { title: "Create your account", robots: { index: false } };

type Props = { searchParams: Promise<{ intent?: string; next?: string }> };

export default function RegisterPage(props: Props) {
  return (
    <>
      <h1 className="text-4xl font-semibold">Join Vintology</h1>
      <p className="mb-6 mt-2 text-ink-3">One account to shop, bargain and sell.</p>
      <Suspense fallback={<div className="h-96" />}>
        <Body {...props} />
      </Suspense>
      <p className="mt-8 text-center text-sm text-ink-3">
        Already have an account? <Link href="/login" className="font-semibold text-gold-ink hover:underline">Sign in</Link>
      </p>
    </>
  );
}

async function Body({ searchParams }: Props) {
  const sp = await searchParams;
  const next = sp.next ? safeNext(sp.next, "/account") : undefined;
  const google = firebaseWebConfig();
  return (
    <>
      {google && <GoogleSignIn config={google} next={next} label="Sign up with Google" />}
      <RegisterForm initialIntent={sp.intent ?? "shopper"} next={next} />
    </>
  );
}

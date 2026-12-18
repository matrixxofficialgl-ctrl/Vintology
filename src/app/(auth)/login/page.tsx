import type { Metadata } from "next";
import Link from "@/components/ui/link";
import { Suspense } from "react";
import { LoginForm } from "@/components/auth/forms";
import { safeNext } from "@/lib/utils";
import { GoogleSignIn } from "@/components/auth/google-sign-in";
import { firebaseWebConfig } from "@/server/auth/firebase";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

type Props = { searchParams: Promise<{ next?: string; reset?: string }> };

export default function LoginPage(props: Props) {
  return (
    <>
      <h1 className="text-4xl font-semibold">Welcome back</h1>
      <p className="mb-8 mt-2 text-ink-3">Sign in to buy, bargain and manage your orders.</p>
      <Suspense fallback={<div className="h-64" />}>
        <Body {...props} />
      </Suspense>
      <p className="mt-8 text-center text-sm text-ink-3">
        New to Vintology? <Link href="/register" className="font-semibold text-gold-ink hover:underline">Create an account</Link>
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
      {google && <GoogleSignIn config={google} next={next} />}
      {sp.reset && <p className="mb-4 rounded-xl bg-success-wash p-3 text-sm text-success">Password updated. Please sign in.</p>}
      <LoginForm next={next} />
    </>
  );
}
